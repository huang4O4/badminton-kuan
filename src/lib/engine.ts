import "server-only";
import { db } from "./db";
import { HttpError, type Organizer } from "./auth";
import { isLevel, type Level } from "./levels";
import { buildHistory, makeMatch, perPersonCost, rerollSplit, sortQueue, type PastMatch, type QueuePlayer } from "./pairing";
import type { CourtView, SessionInfo, SessionPlayerView, SessionState } from "./types";

const SESSION_COLS = "id,organizer_id,name,play_date,start_time,end_time,location,courts,total_price,share_code,status,updated_at";

type Row = Record<string, unknown>;

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export async function getOwnedSession(user: Organizer, sessionId: string) {
  const s = check(await db().from("sessions").select(SESSION_COLS).eq("id", sessionId).maybeSingle()) as Row | null;
  if (!s) throw new HttpError(404, "ไม่พบก๊วน");
  if (s.organizer_id !== user.id && user.role !== "super_admin") throw new HttpError(403, "ไม่มีสิทธิ์");
  return s;
}

async function loadPlayers(sessionId: string): Promise<SessionPlayerView[]> {
  const rows = check(
    await db()
      .from("session_players")
      .select("id,player_id,level,status,games_played,queued_at,players(nickname)")
      .eq("session_id", sessionId)
      .order("created_at"),
  ) as Row[];
  return rows.map((r) => ({
    id: r.id as string,
    playerId: r.player_id as string,
    nickname: ((r.players as Row | null)?.nickname as string) ?? "?",
    level: r.level as Level,
    status: r.status as SessionPlayerView["status"],
    gamesPlayed: r.games_played as number,
    queuedAt: r.queued_at as string,
  }));
}

async function loadLiveMatches(sessionId: string) {
  return check(
    await db()
      .from("matches")
      .select("id,court_no,started_at,match_players(player_id,team)")
      .eq("session_id", sessionId)
      .eq("status", "playing"),
  ) as { id: string; court_no: number; started_at: string; match_players: { player_id: string; team: "A" | "B" }[] }[];
}

async function loadHistory(sessionId: string): Promise<PastMatch[]> {
  const rows = check(
    await db().from("matches").select("match_players(player_id,team)").eq("session_id", sessionId).eq("status", "finished"),
  ) as { match_players: { player_id: string; team: string }[] }[];
  return rows.map((m) => ({
    teamA: m.match_players.filter((x) => x.team === "A").map((x) => x.player_id),
    teamB: m.match_players.filter((x) => x.team === "B").map((x) => x.player_id),
  }));
}

const toQueue = (p: SessionPlayerView): QueuePlayer & { spId: string } => ({
  spId: p.id,
  playerId: p.playerId,
  level: p.level,
  status: p.status,
  gamesPlayed: p.gamesPlayed,
  queuedAt: new Date(p.queuedAt).getTime(),
});

export async function buildState(sessionRow: Row): Promise<SessionState> {
  const sessionId = sessionRow.id as string;
  const [players, live, finished] = await Promise.all([
    loadPlayers(sessionId),
    loadLiveMatches(sessionId),
    db().from("matches").select("id", { count: "exact", head: true }).eq("session_id", sessionId).eq("status", "finished"),
  ]);
  const byPid = new Map(players.map((p) => [p.playerId, p]));
  const courtsN = sessionRow.courts as number;
  const courts: CourtView[] = [];
  const maxCourt = Math.max(courtsN, ...live.map((m) => m.court_no));
  for (let c = 1; c <= maxCourt; c++) {
    const m = live.find((x) => x.court_no === c);
    courts.push({
      courtNo: c,
      match: m
        ? {
            id: m.id,
            startedAt: m.started_at,
            teamA: m.match_players.filter((x) => x.team === "A").map((x) => byPid.get(x.player_id)!).filter(Boolean),
            teamB: m.match_players.filter((x) => x.team === "B").map((x) => byPid.get(x.player_id)!).filter(Boolean),
          }
        : null,
    });
  }
  const queueOrder = sortQueue(players.map(toQueue)).map((q) => byPid.get(q.playerId)!);
  const headcount = players.length;
  const total = Number(sessionRow.total_price);
  const session: SessionInfo = {
    id: sessionId,
    name: sessionRow.name as string,
    play_date: sessionRow.play_date as string,
    start_time: (sessionRow.start_time as string | null) ?? null,
    end_time: (sessionRow.end_time as string | null) ?? null,
    location: (sessionRow.location as string | null) ?? null,
    courts: courtsN,
    total_price: total,
    share_code: sessionRow.share_code as string,
    status: sessionRow.status as SessionInfo["status"],
    updated_at: sessionRow.updated_at as string,
  };
  return {
    session,
    headcount,
    perPerson: perPersonCost(total, headcount),
    courts,
    queue: queueOrder,
    resting: players.filter((p) => p.status === "resting"),
    players,
    gamesFinished: finished.count ?? 0,
    serverTime: new Date().toISOString(),
  };
}

async function setSP(spId: string, patch: Row) {
  check(await db().from("session_players").update(patch).eq("id", spId));
}

/** Put the next balanced 4 on every empty court. */
export async function fillCourts(sessionId: string) {
  const s = check(await db().from("sessions").select("courts,status").eq("id", sessionId).single()) as Row;
  if (s.status !== "live") return;
  const [players, live, history] = await Promise.all([loadPlayers(sessionId), loadLiveMatches(sessionId), loadHistory(sessionId)]);
  const pool = players.map(toQueue);
  const busy = new Set(live.map((m) => m.court_no));
  for (let court = 1; court <= (s.courts as number); court++) {
    if (busy.has(court)) continue;
    const split = makeMatch(pool, buildHistory(history));
    if (!split) break;
    const ins = await db().from("matches").insert({ session_id: sessionId, court_no: court, status: "playing" }).select("id").single();
    if (ins.error) {
      // another request already filled this court
      if (ins.error.message.includes("matches_one_live_per_court")) continue;
      throw new Error(ins.error.message);
    }
    const matchId = (ins.data as Row).id as string;
    check(
      await db().from("match_players").insert([
        ...split.teamA.map((player_id) => ({ match_id: matchId, player_id, team: "A" })),
        ...split.teamB.map((player_id) => ({ match_id: matchId, player_id, team: "B" })),
      ]),
    );
    for (const pid of [...split.teamA, ...split.teamB]) {
      const q = pool.find((x) => x.playerId === pid)!;
      q.status = "playing";
      await setSP(q.spId, { status: "playing" });
    }
  }
}

async function finishMatch(sessionId: string, matchId: string, status: "finished" | "cancelled") {
  const upd = check(
    await db()
      .from("matches")
      .update({ status, ended_at: new Date().toISOString() })
      .eq("id", matchId)
      .eq("session_id", sessionId)
      .eq("status", "playing")
      .select("id,match_players(player_id)"),
  ) as { id: string; match_players: { player_id: string }[] }[];
  if (!upd.length) return false; // already ended (double tap)
  const pids = upd[0].match_players.map((x) => x.player_id);
  const players = await loadPlayers(sessionId);
  const now = Date.now();
  // stagger by ms so order within the 4 is stable
  let i = 0;
  for (const p of players.filter((x) => pids.includes(x.playerId))) {
    await setSP(p.id, {
      status: p.status === "playing" ? "waiting" : p.status,
      games_played: status === "finished" ? p.gamesPlayed + 1 : p.gamesPlayed,
      queued_at: status === "finished" ? new Date(now + i++).toISOString() : p.queuedAt,
    });
  }
  return true;
}

export async function endMatch(sessionId: string, matchId: string) {
  await finishMatch(sessionId, matchId, "finished");
  await fillCourts(sessionId);
}

export async function rerollCourt(sessionId: string, matchId: string) {
  const live = (await loadLiveMatches(sessionId)).find((m) => m.id === matchId);
  if (!live) throw new HttpError(404, "ไม่พบเกมนี้");
  const players = await loadPlayers(sessionId);
  const four = live.match_players.map((mp) => {
    const p = players.find((x) => x.playerId === mp.player_id)!;
    return { playerId: p.playerId, level: p.level };
  });
  const current = {
    teamA: live.match_players.filter((x) => x.team === "A").map((x) => x.player_id),
    teamB: live.match_players.filter((x) => x.team === "B").map((x) => x.player_id),
  };
  const split = rerollSplit(four, current, buildHistory(await loadHistory(sessionId)));
  for (const pid of split.teamA) check(await db().from("match_players").update({ team: "A" }).eq("match_id", matchId).eq("player_id", pid));
  for (const pid of split.teamB) check(await db().from("match_players").update({ team: "B" }).eq("match_id", matchId).eq("player_id", pid));
}

/** Swap a player on court with another player on the same court (switch teams) or with someone waiting/resting. */
export async function swapPlayer(sessionId: string, matchId: string, outPlayerId: string, inPlayerId: string) {
  const live = (await loadLiveMatches(sessionId)).find((m) => m.id === matchId);
  if (!live) throw new HttpError(404, "ไม่พบเกมนี้");
  const outMp = live.match_players.find((x) => x.player_id === outPlayerId);
  if (!outMp) throw new HttpError(400, "ผู้เล่นไม่ได้อยู่ในคอร์ทนี้");
  const inMp = live.match_players.find((x) => x.player_id === inPlayerId);
  if (inMp) {
    if (inMp.team === outMp.team) return;
    await db().from("match_players").update({ team: inMp.team }).eq("match_id", matchId).eq("player_id", outPlayerId);
    await db().from("match_players").update({ team: outMp.team }).eq("match_id", matchId).eq("player_id", inPlayerId);
    return;
  }
  const players = await loadPlayers(sessionId);
  const pin = players.find((x) => x.playerId === inPlayerId);
  const pout = players.find((x) => x.playerId === outPlayerId);
  if (!pin || !pout || (pin.status !== "waiting" && pin.status !== "resting")) throw new HttpError(400, "เลือกได้เฉพาะคนที่รอคิวหรือพักอยู่");
  check(await db().from("match_players").update({ player_id: inPlayerId }).eq("match_id", matchId).eq("player_id", outPlayerId));
  await setSP(pin.id, { status: "playing" });
  // the one swapped out takes the incoming player's place in the queue
  await setSP(pout.id, { status: "waiting", queued_at: pin.status === "waiting" ? pin.queuedAt : new Date().toISOString() });
}

export async function setResting(sessionId: string, spId: string, resting: boolean) {
  const p = (await loadPlayers(sessionId)).find((x) => x.id === spId);
  if (!p) throw new HttpError(404, "ไม่พบผู้เล่น");
  if (p.status === "playing") throw new HttpError(400, "ผู้เล่นกำลังเล่นอยู่ รอจบเกมก่อน");
  if (resting) await setSP(spId, { status: "resting" });
  else {
    await setSP(spId, { status: "waiting", queued_at: new Date().toISOString() });
    await fillCourts(sessionId);
  }
}

export async function setLevel(user: Organizer, sessionId: string, spId: string, level: string) {
  if (!isLevel(level)) throw new HttpError(400, "ระดับไม่ถูกต้อง");
  const p = (await loadPlayers(sessionId)).find((x) => x.id === spId);
  if (!p) throw new HttpError(404, "ไม่พบผู้เล่น");
  await setSP(spId, { level });
  await db().from("players").update({ level }).eq("id", p.playerId).eq("organizer_id", user.id);
}

export async function removeFromSession(sessionId: string, spId: string) {
  const p = (await loadPlayers(sessionId)).find((x) => x.id === spId);
  if (!p) throw new HttpError(404, "ไม่พบผู้เล่น");
  if (p.status === "playing") throw new HttpError(400, "ผู้เล่นกำลังเล่นอยู่ รอจบเกมก่อน");
  if (p.gamesPlayed === 0) check(await db().from("session_players").delete().eq("id", spId));
  else await setSP(spId, { status: "left" }); // played already -> still counts for cost split
}

export async function rejoin(sessionId: string, spId: string) {
  await setSP(spId, { status: "waiting", queued_at: new Date().toISOString() });
  await fillCourts(sessionId);
}

/** Add saved players (by id) and/or a brand-new player to the session. */
export async function addToSession(user: Organizer, sessionId: string, input: { playerIds?: string[]; nickname?: string; level?: string }) {
  const ids = [...(input.playerIds ?? [])];
  if (input.nickname) {
    const nickname = input.nickname.trim().slice(0, 40);
    if (!nickname) throw new HttpError(400, "กรุณาใส่ชื่อ");
    if (!isLevel(input.level)) throw new HttpError(400, "กรุณาเลือกระดับ");
    const existing = check(await db().from("players").select("id").eq("organizer_id", user.id).eq("nickname", nickname).maybeSingle()) as Row | null;
    if (existing) {
      await db().from("players").update({ level: input.level }).eq("id", existing.id as string);
      ids.push(existing.id as string);
    } else {
      const ins = check(await db().from("players").insert({ organizer_id: user.id, nickname, level: input.level }).select("id").single()) as Row;
      ids.push(ins.id as string);
    }
  }
  if (!ids.length) return;
  const saved = check(await db().from("players").select("id,level").eq("organizer_id", user.id).in("id", ids)) as Row[];
  const already = new Set((await loadPlayers(sessionId)).map((p) => p.playerId));
  const rows = saved.filter((p) => !already.has(p.id as string)).map((p) => ({ session_id: sessionId, player_id: p.id, level: p.level, status: "waiting" }));
  if (rows.length) check(await db().from("session_players").insert(rows));
  await fillCourts(sessionId);
}

export async function startSession(sessionId: string) {
  check(await db().from("sessions").update({ status: "live" }).eq("id", sessionId));
  await fillCourts(sessionId);
}

export async function endSession(sessionId: string) {
  for (const m of await loadLiveMatches(sessionId)) await finishMatch(sessionId, m.id, "finished");
  check(await db().from("sessions").update({ status: "ended" }).eq("id", sessionId));
}

export async function updateSettings(sessionId: string, patch: { courts?: number; total_price?: number; name?: string; location?: string | null; play_date?: string; start_time?: string | null; end_time?: string | null }) {
  const clean: Row = {};
  if (patch.courts !== undefined) {
    const c = Math.round(Number(patch.courts));
    if (!(c >= 1 && c <= 10)) throw new HttpError(400, "จำนวนคอร์ท 1-10");
    const live = await loadLiveMatches(sessionId);
    if (live.some((m) => m.court_no > c)) throw new HttpError(400, "มีเกมที่ยังเล่นอยู่ในคอร์ทที่จะลด รอจบเกมก่อน");
    clean.courts = c;
  }
  if (patch.total_price !== undefined) {
    const t = Number(patch.total_price);
    if (!(t >= 0 && t < 1_000_000)) throw new HttpError(400, "ราคาไม่ถูกต้อง");
    clean.total_price = t;
  }
  if (patch.name !== undefined) {
    const n = String(patch.name).trim().slice(0, 80);
    if (!n) throw new HttpError(400, "กรุณาใส่ชื่อก๊วน");
    clean.name = n;
  }
  if (patch.location !== undefined) clean.location = patch.location ? String(patch.location).slice(0, 120) : null;
  if (patch.play_date !== undefined) clean.play_date = patch.play_date;
  if (patch.start_time !== undefined) clean.start_time = patch.start_time || null;
  if (patch.end_time !== undefined) clean.end_time = patch.end_time || null;
  if (Object.keys(clean).length) check(await db().from("sessions").update(clean).eq("id", sessionId));
  await fillCourts(sessionId);
}

export function newShareCode(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export async function stateBySessionId(sessionId: string) {
  const s = check(await db().from("sessions").select(SESSION_COLS).eq("id", sessionId).single()) as Row;
  return buildState(s);
}

export async function stateByShareCode(code: string) {
  if (!/^[a-z0-9]{6,16}$/.test(code)) return null;
  const s = check(await db().from("sessions").select(SESSION_COLS).eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) return null;
  return buildState(s);
}
