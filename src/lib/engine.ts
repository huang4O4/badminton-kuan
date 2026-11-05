import "server-only";
import { db } from "./db";
import { HttpError, type Organizer } from "./auth";
import { isLevel, type Level } from "./levels";
import { bestSplit, buildHistory, nextAutoFour, perPersonCost, pickForCourt, rerollSplit, sortQueue, type PastMatch, type QueuePlayer, type Reservation } from "./pairing";
import { requeueAtStart } from "./queue-reset";
import { busyInMatch, canReserve, eligibleForCourt, startedCourtOf } from "./reservations";
import type { CourtView, SessionInfo, SessionPlayerView, SessionState } from "./types";

const SESSION_COLS = "id,organizer_id,name,play_date,start_time,end_time,location,courts,total_price,share_code,status,auto_start,updated_at";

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
    reservedCourt: null,
  }));
}

async function loadLiveMatches(sessionId: string) {
  return check(
    await db()
      .from("matches")
      .select("id,court_no,started,started_at,match_players(player_id,team)")
      .eq("session_id", sessionId)
      .eq("status", "playing"),
  ) as { id: string; court_no: number; started: boolean; started_at: string; match_players: { player_id: string; team: "A" | "B" }[] }[];
}

type ResRow = { court_no: number; player_id: string; team: "A" | "B" };

async function loadReservations(sessionId: string): Promise<ResRow[]> {
  return check(await db().from("court_reservations").select("court_no,player_id,team").eq("session_id", sessionId).order("created_at")) as ResRow[];
}

function reservationOf(rows: ResRow[], court: number): Reservation | null {
  const mine = rows.filter((r) => r.court_no === court);
  if (!mine.length) return null;
  return { teamA: mine.filter((r) => r.team === "A").map((r) => r.player_id), teamB: mine.filter((r) => r.team === "B").map((r) => r.player_id) };
}

async function dropReservation(sessionId: string, playerId: string) {
  check(await db().from("court_reservations").delete().eq("session_id", sessionId).eq("player_id", playerId));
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
  const [players, live, finished, res] = await Promise.all([
    loadPlayers(sessionId),
    loadLiveMatches(sessionId),
    db().from("matches").select("id", { count: "exact", head: true }).eq("session_id", sessionId).eq("status", "finished"),
    loadReservations(sessionId),
  ]);
  for (const r of res) {
    const p = players.find((x) => x.playerId === r.player_id);
    if (p) p.reservedCourt = r.court_no;
  }
  const byPid = new Map(players.map((p) => [p.playerId, p]));
  const pick = (ids: string[]) => ids.map((id) => byPid.get(id)!).filter(Boolean);
  const courtsN = sessionRow.courts as number;
  const onStarted = startedCourtOf(live);
  const courts: CourtView[] = [];
  const maxCourt = Math.max(courtsN, ...live.map((m) => m.court_no));
  for (let c = 1; c <= maxCourt; c++) {
    const m = live.find((x) => x.court_no === c);
    const w = reservationOf(res, c);
    courts.push({
      courtNo: c,
      match: m
        ? {
            id: m.id,
            started: m.started !== false,
            startedAt: m.started_at,
            busy: busyInMatch(live, m.id),
            teamA: pick(m.match_players.filter((x) => x.team === "A").map((x) => x.player_id)),
            teamB: pick(m.match_players.filter((x) => x.team === "B").map((x) => x.player_id)),
          }
        : null,
      waiting: w ? { teamA: pick(w.teamA), teamB: pick(w.teamB), busy: [...w.teamA, ...w.teamB].filter((id) => onStarted.has(id)).map((id) => ({ playerId: id, courtNo: onStarted.get(id)! })) } : null,
    });
  }
  const queueOrder = sortQueue(players.map(toQueue)).map((q) => byPid.get(q.playerId)!);
  const reservedIds = new Set(res.map((r) => r.player_id));
  const nextAuto = (nextAutoFour(players.map(toQueue), reservedIds) ?? []).map((q) => q.playerId);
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
    auto_start: sessionRow.auto_start === true,
    updated_at: sessionRow.updated_at as string,
  };
  return {
    session,
    headcount,
    perPerson: perPersonCost(total, headcount),
    courts,
    queue: queueOrder,
    nextAuto,
    resting: players.filter((p) => p.status === "resting"),
    players,
    gamesFinished: finished.count ?? 0,
    serverTime: new Date().toISOString(),
  };
}

async function setSP(spId: string, patch: Row) {
  check(await db().from("session_players").update(patch).eq("id", spId));
}

const BUSY = "สถานะผู้เล่นเปลี่ยนไปแล้ว ลองใหม่อีกครั้ง";

/** Update only if the player is still in one of `from` statuses; throws 409 when someone else got there first. */
async function setSPIf(spId: string, from: SessionPlayerView["status"][], patch: Row) {
  const rows = check(await db().from("session_players").update(patch).eq("id", spId).in("status", from).select("id")) as Row[];
  if (!rows.length) throw new HttpError(409, BUSY);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function assertId(id: string) {
  if (!UUID.test(id)) throw new HttpError(400, "bad id");
}

/**
 * Put the next team on empty courts (all of them, or only `only`).
 * A court's own waiting team ("ทีมรอ") goes first; otherwise the next balanced 4 from the queue, never taking
 * anyone reserved for another court. The team enters as รอเริ่ม, or straight into play when auto_start is on.
 * Each claim goes through the claim_court RPC, which locks the session and refuses if the court is taken or any
 * of the 4 stopped waiting / got reserved elsewhere. On a refusal, re-read and pick again.
 * Returns the courts that got a team.
 */
export async function fillCourts(sessionId: string, only?: number[]): Promise<number[]> {
  const filled: number[] = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    const [sRes, players, live, history, res] = await Promise.all([
      db().from("sessions").select("courts,status,auto_start").eq("id", sessionId).single(),
      loadPlayers(sessionId),
      loadLiveMatches(sessionId),
      loadHistory(sessionId),
      loadReservations(sessionId),
    ]);
    const s = check(sRes) as Row;
    if (s.status !== "live") return filled;
    const pool = players.map(toQueue);
    const busy = new Set(live.map((m) => m.court_no));
    const onStarted = startedCourtOf(live);
    const reserved = new Set(res.map((r) => r.player_id));
    const hist = buildHistory(history);
    let conflict = false;
    for (let court = 1; court <= (s.courts as number); court++) {
      if (busy.has(court) || (only && !only.includes(court))) continue;
      const r = reservationOf(res, court);
      // this court's own waiting team may hold people still in a started game elsewhere: they go on as รอเริ่ม
      const split = pickForCourt(eligibleForCourt(pool, r, live), reserved, r, hist);
      if (!split) continue;
      const anyBusy = [...split.teamA, ...split.teamB].some((pid) => onStarted.has(pid));
      const matchId = check(
        await db().rpc("claim_court", { p_session: sessionId, p_court: court, p_team_a: split.teamA, p_team_b: split.teamB, p_started: s.auto_start === true && !anyBusy }),
      ) as string | null;
      if (!matchId) {
        conflict = true;
        break;
      }
      filled.push(court);
      for (const pid of [...split.teamA, ...split.teamB]) {
        pool.find((x) => x.playerId === pid)!.status = "playing";
        reserved.delete(pid);
      }
    }
    if (!conflict) return filled;
  }
  return filled;
}

/** Re-fill only when the organizer turned on เริ่มเกมอัตโนมัติ (hands-off mode); otherwise empty courts wait for จัดคู่. */
async function autoFill(sessionId: string) {
  const s = check(await db().from("sessions").select("auto_start").eq("id", sessionId).single()) as Row;
  if (s.auto_start === true) await fillCourts(sessionId);
}

async function finishMatch(sessionId: string, matchId: string, status: "finished" | "cancelled") {
  assertId(matchId);
  return check(await db().rpc("finish_game", { p_session: sessionId, p_match: matchId, p_status: status })) as boolean;
}

/** End a started game: stats +1, the 4 go to the back of the queue, the next team enters that court. Idempotent. */
export async function endMatch(sessionId: string, matchId: string) {
  assertId(matchId);
  const m = check(await db().from("matches").select("court_no").eq("id", matchId).eq("session_id", sessionId).maybeSingle()) as Row | null;
  if (!m) throw new HttpError(404, "ไม่พบเกมนี้");
  const ended = await finishMatch(sessionId, matchId, "finished");
  if (ended) await fillCourts(sessionId, [m.court_no as number]);
  return ended;
}

/** Public share link: anyone may end a game that is currently being played, nothing else. */
export async function endMatchByShareCode(code: string, matchId: string) {
  if (!/^[a-z0-9]{6,16}$/.test(code)) throw new HttpError(404, "ไม่พบก๊วน");
  assertId(matchId);
  const s = check(await db().from("sessions").select("id,status").eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) throw new HttpError(404, "ไม่พบก๊วน");
  if (s.status !== "live") throw new HttpError(400, "ก๊วนนี้ไม่ได้เปิดอยู่");
  const m = check(
    await db().from("matches").select("id,status,started").eq("id", matchId).eq("session_id", s.id as string).maybeSingle(),
  ) as Row | null;
  if (!m) throw new HttpError(404, "ไม่พบเกมนี้");
  if (m.status !== "playing") return { ended: false }; // already ended by someone else: not an error
  if (m.started !== true) throw new HttpError(400, "เกมนี้ยังไม่เริ่ม");
  return { ended: await endMatch(s.id as string, matchId) };
}

/** ▶ เริ่มเกม on a court that is waiting to start. Refused while one of the 4 is still in a game on another court. */
export async function startGame(sessionId: string, matchId: string) {
  assertId(matchId);
  const r = check(await db().rpc("start_game", { p_session: sessionId, p_match: matchId })) as string;
  if (r === "busy") throw new HttpError(409, "ยังมีคนเล่นอยู่คอร์ทอื่น รอเล่นจบ หรือแตะชื่อเพื่อเปลี่ยน");
  if (r !== "ok") throw new HttpError(409, "เกมนี้เริ่มไปแล้ว หรือคอร์ทเปลี่ยนไปแล้ว");
}

/** Take a รอเริ่ม team off the court: they go back to the queue keeping their spot. */
export async function cancelGame(sessionId: string, matchId: string) {
  assertId(matchId);
  const live = (await loadLiveMatches(sessionId)).find((m) => m.id === matchId);
  if (!live) throw new HttpError(404, "ไม่พบเกมนี้");
  if (live.started !== false) throw new HttpError(400, "เกมเริ่มไปแล้ว ใช้ปุ่มจบเกม");
  await finishMatch(sessionId, matchId, "cancelled");
}

/** จัดคู่ on an empty court. */
export async function dealCourt(sessionId: string, court: number) {
  const c = Math.round(Number(court));
  if (!(c >= 1 && c <= 10)) throw new HttpError(400, "bad court");
  const filled = await fillCourts(sessionId, [c]);
  if (!filled.length) throw new HttpError(400, "คนในคิวไม่พอ 4 คน");
}

export async function setAutoStart(sessionId: string, on: boolean) {
  check(await db().from("sessions").update({ auto_start: on }).eq("id", sessionId));
  if (on) await fillCourts(sessionId);
}

/** Arrange the waiting team ("ทีมรอ") for one court from people in the queue or still in a started game; teams balanced like a normal pick. */
export async function reserveCourt(sessionId: string, court: number, playerIds: unknown) {
  const c = Math.round(Number(court));
  if (!Array.isArray(playerIds) || playerIds.length !== 4 || new Set(playerIds).size !== 4) throw new HttpError(400, "เลือกให้ครบ 4 คน");
  const ids = playerIds.map(String);
  ids.forEach(assertId);
  const [players, res, history] = await Promise.all([loadPlayers(sessionId), loadReservations(sessionId), loadHistory(sessionId)]);
  const four = ids.map((id) => players.find((p) => p.playerId === id));
  const live = await loadLiveMatches(sessionId);
  if (four.some((p) => !p || !canReserve(p, live))) throw new HttpError(400, "เลือกได้เฉพาะคนที่รอคิว หรือกำลังเล่นอยู่ (ที่ยังไม่ได้อยู่ในคอร์ทรอเริ่ม)");
  if (res.some((r) => ids.includes(r.player_id) && r.court_no !== c)) throw new HttpError(400, "มีคนที่อยู่ในทีมรอของคอร์ทอื่นแล้ว");
  const split = bestSplit(four.map((p) => ({ playerId: p!.playerId, level: p!.level })), buildHistory(history));
  const ok = check(await db().rpc("set_reservation", { p_session: sessionId, p_court: c, p_team_a: split.teamA, p_team_b: split.teamB })) as boolean;
  if (!ok) throw new HttpError(409, BUSY);
}

/** 🔀 a court's waiting team into a different balanced split. */
export async function rerollReservation(sessionId: string, court: number) {
  const c = Math.round(Number(court));
  const [players, res, history] = await Promise.all([loadPlayers(sessionId), loadReservations(sessionId), loadHistory(sessionId)]);
  const r = reservationOf(res, c);
  if (!r || r.teamA.length + r.teamB.length !== 4) throw new HttpError(400, "ทีมรอยังไม่ครบ 4 คน");
  const four = [...r.teamA, ...r.teamB].map((id) => players.find((p) => p.playerId === id)!).map((p) => ({ playerId: p.playerId, level: p.level }));
  const split = rerollSplit(four, r, buildHistory(history));
  const ok = check(await db().rpc("set_reservation", { p_session: sessionId, p_court: c, p_team_a: split.teamA, p_team_b: split.teamB })) as boolean;
  if (!ok) throw new HttpError(409, BUSY);
}

export async function clearReservation(sessionId: string, court: number) {
  check(await db().from("court_reservations").delete().eq("session_id", sessionId).eq("court_no", Math.round(Number(court))));
}

export async function rerollCourt(sessionId: string, matchId: string) {
  assertId(matchId);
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
  [matchId, outPlayerId, inPlayerId].forEach(assertId);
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
  await setSPIf(pin.id, ["waiting", "resting"], { status: "playing" });
  const moved = check(
    await db().from("match_players").update({ player_id: inPlayerId }).eq("match_id", matchId).eq("player_id", outPlayerId).select("player_id"),
  ) as Row[];
  if (!moved.length) {
    await setSP(pin.id, { status: pin.status, queued_at: pin.queuedAt }); // undo, match changed under us
    throw new HttpError(409, BUSY);
  }
  await dropReservation(sessionId, inPlayerId);
  // still in a game on another court (was lined up here from a waiting team): stays there, not back to the queue
  const stillOnCourt = (await loadLiveMatches(sessionId)).some((m) => m.match_players.some((x) => x.player_id === outPlayerId));
  if (stillOnCourt) return;
  // the one swapped out takes the incoming player's place in the queue
  await setSP(pout.id, { status: "waiting", queued_at: pin.status === "waiting" ? pin.queuedAt : new Date().toISOString() });
}

export async function setResting(sessionId: string, spId: string, resting: boolean) {
  const p = (await loadPlayers(sessionId)).find((x) => x.id === spId);
  if (!p) throw new HttpError(404, "ไม่พบผู้เล่น");
  if (p.status === "playing") throw new HttpError(400, "ผู้เล่นกำลังเล่นอยู่ รอจบเกมก่อน");
  if (resting) {
    await setSPIf(spId, ["waiting", "resting"], { status: "resting" });
    await dropReservation(sessionId, p.playerId); // the court's waiting team becomes incomplete; filled from the queue later
  } else {
    await setSPIf(spId, ["resting", "waiting"], { status: "waiting", queued_at: new Date().toISOString() });
    await autoFill(sessionId);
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
  if (p.gamesPlayed === 0) check(await db().from("session_players").delete().eq("id", spId).neq("status", "playing")); // reservation cascades
  else {
    await setSPIf(spId, ["waiting", "resting", "left"], { status: "left" }); // played already -> still counts for cost split
    await dropReservation(sessionId, p.playerId);
  }
}

export async function rejoin(sessionId: string, spId: string) {
  assertId(spId);
  await setSPIf(spId, ["left", "resting"], { status: "waiting", queued_at: new Date().toISOString() });
  await autoFill(sessionId);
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
  await autoFill(sessionId);
}

export async function startSession(sessionId: string) {
  // only the scheduled/ended -> live transition resets wait clocks (a double tap on "start" must not)
  const went = check(await db().from("sessions").update({ status: "live" }).eq("id", sessionId).neq("status", "live").select("id")) as Row[];
  if (went.length) {
    const plan = requeueAtStart(await loadPlayers(sessionId), Date.now());
    await Promise.all(plan.map((x) => db().from("session_players").update({ queued_at: x.queuedAt }).eq("id", x.id).eq("status", "waiting")));
  }
  await fillCourts(sessionId);
}

export async function endSession(sessionId: string) {
  for (const m of await loadLiveMatches(sessionId)) await finishMatch(sessionId, m.id, m.started === false ? "cancelled" : "finished");
  check(await db().from("court_reservations").delete().eq("session_id", sessionId));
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
    check(await db().from("court_reservations").delete().eq("session_id", sessionId).gt("court_no", c));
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
  await autoFill(sessionId);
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
