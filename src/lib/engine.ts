import "server-only";
import { db } from "./db";
import { HttpError, type Organizer } from "./auth";
import { isSessionLevel, levelPoints, sessionLevels } from "./levels";
import { bestSplit, buildHistory, perPersonCost, pickFromEveryone, type PastMatch, type QueuePlayer } from "./pairing";
import { requeueAtStart } from "./queue-reset";
import { busyCourtOf, busyInMatch, canReserve, inNotStarted, startedCourtOf, type LiveRow } from "./reservations";
import { blockedCourts, blockedError, courtNumbers, courtOrder, parseCourtNumbers } from "./courts";
import { computeRanking, countsForRank } from "./ranking";
import { reopenError } from "./reopen";
import { LEFT_ERROR, ownHomeChange, ownStatusChange, restPlan, statusAfterClose } from "./ready";
import { FULL_ERROR, isFull, newSessionPlayerRow, registeredLevel, type RosterLevel } from "./join";
import { grantError, isActiveHelper, isHelperAction, NOT_HELPER } from "./helper";
import { canEndMatch, SHARE_CODE_RE, type LineProfile } from "./player-flow";
import { moveTeam, pickNext, queuedIds, teamIsReady, withoutClaimed, type QueueTeam } from "./team-queue";
import { notifyLater } from "./line-notify";
import { addFriendUrl, lineConfigured } from "./line-push";
import type { CourtView, FinishedGame, QueueTeamView, RankEntry, SessionInfo, SessionPlayerView, SessionState, Viewer } from "./types";

const SESSION_COLS = "id,organizer_id,name,play_date,start_time,end_time,location,courts,court_numbers,total_price,share_code,status,auto_start,line_notify,rank_reset_at,levels,updated_at";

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

async function loadLevels(sessionId: string): Promise<string[]> {
  const s = check(await db().from("sessions").select("levels").eq("id", sessionId).maybeSingle()) as Row | null;
  return sessionLevels(s?.levels);
}

async function loadPlayers(sessionId: string): Promise<SessionPlayerView[]> {
  const [res, levels] = await Promise.all([
    db()
      .from("session_players")
      .select("id,player_id,level,status,games_played,arrived,helper,queued_at,players(nickname,picture_url,line_user_id)")
      .eq("session_id", sessionId)
      .order("created_at"),
    loadLevels(sessionId),
  ]);
  const rows = check(res) as Row[];
  return rows.map((r) => ({
    id: r.id as string,
    playerId: r.player_id as string,
    nickname: ((r.players as Row | null)?.nickname as string) ?? "?",
    pictureUrl: ((r.players as Row | null)?.picture_url as string | null) ?? null,
    level: (r.level as string | null) ?? null,
    points: levelPoints(levels, r.level as string | null),
    status: r.status as SessionPlayerView["status"],
    gamesPlayed: r.games_played as number,
    arrived: r.arrived === true,
    helper: r.helper === true,
    lineLinked: !!(r.players as Row | null)?.line_user_id,
    queuedAt: r.queued_at as string,
    queuedTeams: [],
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

type TeamRow = { id: string; position: number; queue_team_players: { player_id: string; team: "A" | "B" }[] };

/** The shared waiting-team queue, in order. */
async function loadTeams(sessionId: string): Promise<QueueTeam[]> {
  const rows = check(
    await db().from("queue_teams").select("id,position,queue_team_players(player_id,team)").eq("session_id", sessionId).order("position").order("created_at"),
  ) as TeamRow[];
  return rows
    .filter((t) => t.queue_team_players.length > 0) // emptied by a cascade (player deleted from the session)
    .map((t) => ({
      id: t.id,
      teamA: t.queue_team_players.filter((x) => x.team === "A").map((x) => x.player_id),
      teamB: t.queue_team_players.filter((x) => x.team === "B").map((x) => x.player_id),
    }));
}

/** Take a player out of every waiting team they are in (rest / leave); a team left empty is deleted. */
async function dropReservation(sessionId: string, playerId: string) {
  const rows = check(await db().from("queue_team_players").delete().eq("session_id", sessionId).eq("player_id", playerId).select("team_id")) as Row[];
  for (const r of rows) {
    const left = check(await db().from("queue_team_players").select("player_id").eq("team_id", r.team_id as string).limit(1)) as Row[];
    if (!left.length) check(await db().from("queue_teams").delete().eq("id", r.team_id as string));
  }
}

/** Who played with/against whom: finished games plus games being played now (so the next team mixes courts). */
async function loadHistory(sessionId: string): Promise<PastMatch[]> {
  const rows = check(
    await db().from("matches").select("status,started,match_players(player_id,team)").eq("session_id", sessionId).in("status", ["finished", "playing"]),
  ) as { status: string; started: boolean; match_players: { player_id: string; team: string }[] }[];
  return rows.filter((m) => m.status === "finished" || m.started !== false).map((m) => ({
    teamA: m.match_players.filter((x) => x.team === "A").map((x) => x.player_id),
    teamB: m.match_players.filter((x) => x.team === "B").map((x) => x.player_id),
  }));
}

/** Pairing view of a player. With `live`: busy = in a started game and not yet on a รอเริ่ม court (may join the next team). */
const toQueue = (p: SessionPlayerView, live: LiveRow[] = []): QueuePlayer & { spId: string } => ({
  spId: p.id,
  playerId: p.playerId,
  points: p.points,
  status: p.status,
  busy: p.status === "playing" && startedCourtOf(live).has(p.playerId) && !inNotStarted(live).has(p.playerId),
  gamesPlayed: p.gamesPlayed,
  queuedAt: new Date(p.queuedAt).getTime(),
});

export async function buildState(sessionRow: Row): Promise<SessionState> {
  const sessionId = sessionRow.id as string;
  const [players, live, finishedRows, teamRows] = await Promise.all([
    loadPlayers(sessionId),
    loadLiveMatches(sessionId),
    db().from("matches").select("id,court_no,ended_at,winner_team,auto_closed,match_players(player_id,team)").eq("session_id", sessionId).eq("status", "finished").order("ended_at", { ascending: false }),
    loadTeams(sessionId),
  ]);
  const finished = check(finishedRows) as { id: string; court_no: number; ended_at: string | null; winner_team: "A" | "B" | null; auto_closed?: boolean; match_players: { player_id: string; team: "A" | "B" }[] }[];
  for (const t of teamRows)
    for (const id of [...t.teamA, ...t.teamB]) {
      const p = players.find((x) => x.playerId === id);
      if (p) p.queuedTeams.push(t.id);
    }
  const byPid = new Map(players.map((p) => [p.playerId, p]));
  const pick = (ids: string[]) => ids.map((id) => byPid.get(id)!).filter(Boolean);
  const courtsN = sessionRow.courts as number;
  const nums = courtNumbers(sessionRow.court_numbers, courtsN);
  const busyCourt = busyCourtOf(live);
  // court_no is the real booked number: show the courts in ascending order (a game is never moved)
  const courts: CourtView[] = courtOrder(nums, live.map((m) => m.court_no)).map((c) => {
    const m = live.find((x) => x.court_no === c);
    return {
      courtNo: c,
      label: c,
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
    };
  });
  const queueOrder = players
    .filter((p) => p.status === "waiting")
    .map((p) => toQueue(p))
    .sort((a, b) => a.gamesPlayed - b.gamesPlayed || a.queuedAt - b.queuedAt || a.playerId.localeCompare(b.playerId))
    .map((q) => byPid.get(q.playerId)!);
  const pool = players.map((p) => toQueue(p, live));
  const played = [...finished, ...live.filter((m) => m.started !== false)].map((m) => ({ teamA: m.match_players.filter((x) => x.team === "A").map((x) => x.player_id), teamB: m.match_players.filter((x) => x.team === "B").map((x) => x.player_id) }));
  const next = pickFromEveryone(pool, queuedIds(teamRows), buildHistory(played), () => 0.5);
  const nextAuto = next ? [...next.teamA, ...next.teamB] : [];
  const teams: QueueTeamView[] = teamRows.map((t, i) => {
    const ids = [...t.teamA, ...t.teamB];
    return {
      id: t.id,
      no: i + 1,
      teamA: pick(t.teamA),
      teamB: pick(t.teamB),
      busy: ids.filter((id) => byPid.get(id)?.status === "playing" && busyCourt.has(id)).map((id) => ({ playerId: id, courtNo: busyCourt.get(id)! })),
      ready: teamIsReady(t, pool),
    };
  });
  const idsOf = (m: (typeof finished)[number], t: "A" | "B") => m.match_players.filter((x) => x.team === t).map((x) => x.player_id);
  const resetAt = (sessionRow.rank_reset_at as string | null) ?? null;
  const history: FinishedGame[] = finished.map((m) => ({ id: m.id, courtNo: m.court_no, endedAt: m.ended_at, winner: m.winner_team, autoClosed: m.auto_closed === true, beforeReset: !countsForRank(m.ended_at, resetAt), teamA: pick(idsOf(m, "A")), teamB: pick(idsOf(m, "B")) }));
  const r = computeRanking(players, finished.filter((m) => countsForRank(m.ended_at, resetAt)).map((m) => ({ winner: m.winner_team, teamA: idsOf(m, "A"), teamB: idsOf(m, "B") })));
  const entry = (x: (typeof r.ranked)[number]): RankEntry => ({ playerId: x.player.playerId, nickname: x.player.nickname, pictureUrl: x.player.pictureUrl, level: x.player.level, wins: x.wins, losses: x.losses, matches: x.matches, winRate: x.winRate, rank: x.rank });
  const rank = { ranked: r.ranked.map(entry), unranked: r.unranked.map(entry) };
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
    court_numbers: nums,
    total_price: total,
    share_code: sessionRow.share_code as string,
    status: sessionRow.status as SessionInfo["status"],
    auto_start: sessionRow.auto_start === true,
    line_notify: sessionRow.line_notify === true,
    rank_reset_at: resetAt,
    levels: sessionLevels(sessionRow.levels),
    updated_at: sessionRow.updated_at as string,
  };
  return {
    session,
    headcount,
    perPerson: perPersonCost(total, headcount),
    courts,
    queue: queueOrder,
    teams,
    nextAuto,
    resting: players.filter((p) => p.status === "resting"),
    players,
    gamesFinished: finished.length,
    rank,
    history,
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
 * Put the next team on empty courts (all of them, or only `only`), lowest court number first.
 * The first waiting team ("ทีมถัดไป") whose members are all free goes first; teams with someone still on court are
 * skipped for now and keep their place. With no ready team, the next balanced 4 come from everyone not in any team,
 * including players still in a started game on another court (so courts mix); such a team enters as รอเริ่ม and ▶
 * waits for them. Otherwise the team enters as รอเริ่ม, or straight into play when auto_start is on.
 * Each claim goes through the claim_queue_team RPC, which locks the session, refuses if the court is taken or any of
 * the 4 stopped waiting, and takes the team out of the queue. On a refusal, re-read and pick again.
 * Returns the courts that got a team.
 */
export async function fillCourts(sessionId: string, only?: number[]): Promise<number[]> {
  const filled: number[] = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    const [sRes, players, live, history, teamsNow] = await Promise.all([
      db().from("sessions").select("courts,court_numbers,status,auto_start").eq("id", sessionId).single(),
      loadPlayers(sessionId),
      loadLiveMatches(sessionId),
      loadHistory(sessionId),
      loadTeams(sessionId),
    ]);
    const s = check(sRes) as Row;
    if (s.status !== "live") return filled;
    const pool = players.map((p) => toQueue(p, live));
    const busy = new Set(live.map((m) => m.court_no));
    let teams = teamsNow;
    const hist = buildHistory(history);
    let conflict = false;
    for (const court of courtNumbers(s.court_numbers, s.courts as number)) {
      if (busy.has(court) || (only && !only.includes(court))) continue;
      const next = pickNext(pool, teams, hist);
      if (!next) continue;
      const { teamId, split } = next;
      const ids = [...split.teamA, ...split.teamB];
      const matchId = check(
        await db().rpc("claim_queue_team", { p_session: sessionId, p_court: court, p_team: teamId, p_team_a: split.teamA, p_team_b: split.teamB, p_started: s.auto_start === true }),
      ) as string | null;
      if (!matchId) {
        conflict = true;
        break;
      }
      filled.push(court);
      notifyLater(sessionId, matchId, ids); // LINE ถึงคิวคุณแล้ว to the 4 (team A then B), after the response
      // the 4 are now playing, so another team sharing one of them is not ready and waits for a later court
      for (const pid of ids) Object.assign(pool.find((x) => x.playerId === pid)!, { status: "playing", busy: false });
      teams = withoutClaimed(teams, teamId);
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

function assertWinner(w: unknown): "A" | "B" {
  if (w !== "A" && w !== "B") throw new HttpError(400, "เลือกทีมที่ชนะก่อน");
  return w;
}

/** End a started game with its winner: stats +1, the 4 go to the back of the queue, the next team enters that court. Idempotent. */
export async function endMatch(sessionId: string, matchId: string, winner: unknown) {
  assertId(matchId);
  const w = assertWinner(winner);
  const m = check(await db().from("matches").select("court_no").eq("id", matchId).eq("session_id", sessionId).maybeSingle()) as Row | null;
  if (!m) throw new HttpError(404, "ไม่พบเกมนี้");
  const ended = check(await db().rpc("finish_game_won", { p_session: sessionId, p_match: matchId, p_winner: w })) as boolean;
  if (ended) {
    await startUnblocked(sessionId);
    await fillCourts(sessionId, [m.court_no as number]);
  }
  return ended;
}

/** เริ่มเกมอัตโนมัติ on: a รอเริ่ม court that was waiting for players on another court starts once they are all free. */
async function startUnblocked(sessionId: string) {
  const s = check(await db().from("sessions").select("auto_start").eq("id", sessionId).single()) as Row;
  if (s.auto_start !== true) return;
  const live = await loadLiveMatches(sessionId);
  for (const m of live) if (m.started === false && busyInMatch(live, m.id).length === 0) await db().rpc("start_game", { p_session: sessionId, p_match: m.id });
}

/** แก้ผู้ชนะ (organizer only, checked by the route): change the winner of a finished game. */
export async function setWinner(sessionId: string, matchId: string, winner: unknown) {
  assertId(matchId);
  const ok = check(await db().rpc("set_match_winner", { p_session: sessionId, p_match: matchId, p_winner: assertWinner(winner) })) as boolean;
  if (!ok) throw new HttpError(404, "ไม่พบเกมที่จบแล้วนี้");
}

/**
 * Share page: end a game that is being played, with its winner. Only the session's organizer or one of the
 * 4 players in that game (logged in with LINE and registered in this roster) may do it.
 */
export async function endMatchByShareCode(code: string, matchId: string, winner: unknown, viewer: Pick<Viewer, "isOrganizer" | "player">) {
  if (!SHARE_CODE_RE.test(code)) throw new HttpError(404, "ไม่พบก๊วน");
  assertId(matchId);
  assertWinner(winner);
  const s = check(await db().from("sessions").select("id,status").eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) throw new HttpError(404, "ไม่พบก๊วน");
  if (s.status !== "live") throw new HttpError(400, "ก๊วนนี้ไม่ได้เปิดอยู่");
  const m = check(
    await db().from("matches").select("id,status,started,match_players(player_id)").eq("id", matchId).eq("session_id", s.id as string).maybeSingle(),
  ) as Row | null;
  if (!m) throw new HttpError(404, "ไม่พบเกมนี้");
  const ids = ((m.match_players as Row[] | null) ?? []).map((x) => x.player_id as string);
  if (!canEndMatch(ids, { isOrganizer: viewer.isOrganizer, playerId: viewer.player?.playerId ?? null })) throw new HttpError(403, "กดจบได้เฉพาะผู้เล่นในเกมนี้");
  if (m.status !== "playing") return { ended: false }; // already ended by someone else: not an error
  if (m.started !== true) throw new HttpError(400, "เกมนี้ยังไม่เริ่ม");
  return { ended: await endMatch(s.id as string, matchId, winner) };
}

const START_GONE = "เกมนี้เริ่มไปแล้ว หรือคอร์ทเปลี่ยนไปแล้ว";

/** ▶ เริ่มเกม on a court that is waiting to start. Refused while one of the 4 is still in a game on another court. */
export async function startGame(sessionId: string, matchId: string) {
  assertId(matchId);
  const r = check(await db().rpc("start_game", { p_session: sessionId, p_match: matchId })) as string;
  if (r === "busy") throw new HttpError(409, "ยังมีคนเล่นอยู่คอร์ทอื่น รอเล่นจบ หรือแตะชื่อเพื่อเปลี่ยน");
  if (r !== "ok") throw new HttpError(409, START_GONE);
}

/**
 * Share page: ▶ เริ่มเกม on a รอเริ่ม court. Same rule as endMatchByShareCode: the session's organizer or one of the
 * 4 players in that game. Already started / no longer on court (someone else got there first) → { started: false }.
 * Still refused (409) while one of the 4 is playing on another court.
 */
export async function startMatchByShareCode(code: string, matchId: string, viewer: Pick<Viewer, "isOrganizer" | "player">) {
  if (!SHARE_CODE_RE.test(code)) throw new HttpError(404, "ไม่พบก๊วน");
  assertId(matchId);
  const s = check(await db().from("sessions").select("id,status").eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) throw new HttpError(404, "ไม่พบก๊วน");
  if (s.status !== "live") throw new HttpError(400, "ก๊วนนี้ไม่ได้เปิดอยู่");
  const m = check(
    await db().from("matches").select("id,status,started,match_players(player_id)").eq("id", matchId).eq("session_id", s.id as string).maybeSingle(),
  ) as Row | null;
  if (!m) throw new HttpError(404, "ไม่พบเกมนี้");
  const ids = ((m.match_players as Row[] | null) ?? []).map((x) => x.player_id as string);
  if (!canEndMatch(ids, { isOrganizer: viewer.isOrganizer, playerId: viewer.player?.playerId ?? null })) throw new HttpError(403, "กดเริ่มได้เฉพาะผู้เล่นในเกมนี้");
  if (m.status !== "playing" || m.started === true) return { started: false };
  try {
    await startGame(s.id as string, matchId);
  } catch (e) {
    if (e instanceof HttpError && e.message === START_GONE) return { started: false }; // lost a race with another tap
    throw e;
  }
  return { started: true };
}

/** Take a รอเริ่ม team off the court: they go back to the queue keeping their spot. */
export async function cancelGame(sessionId: string, matchId: string) {
  assertId(matchId);
  const live = (await loadLiveMatches(sessionId)).find((m) => m.id === matchId);
  if (!live) throw new HttpError(404, "ไม่พบเกมนี้");
  if (live.started !== false) throw new HttpError(400, "เกมเริ่มไปแล้ว ใช้ปุ่มจบเกม");
  await finishMatch(sessionId, matchId, "cancelled");
}

/** จัดคู่ on an empty court (`court` = its real booked number, one of the session's court_numbers). */
export async function dealCourt(sessionId: string, court: number) {
  const c = Number(court);
  const s = check(await db().from("sessions").select("courts,court_numbers").eq("id", sessionId).single()) as Row;
  if (!Number.isInteger(c) || !courtNumbers(s.court_numbers, s.courts as number).includes(c)) throw new HttpError(400, "ไม่มีคอร์ทนี้ในก๊วน");
  const filled = await fillCourts(sessionId, [c]);
  if (!filled.length) throw new HttpError(400, "คนในคิวไม่พอ 4 คน");
}

export async function setAutoStart(sessionId: string, on: boolean) {
  check(await db().from("sessions").update({ auto_start: on }).eq("id", sessionId));
  if (on) await fillCourts(sessionId);
}

/**
 * แจ้งเตือน LINE for this round (super_admin only, checked by the route). Only the flag: courts are not filled.
 * The ended guard is in the UPDATE itself: the route's status read can race endSession / auto_close_stale, and the
 * DB trigger that clears the flag only fires on a status change, so an ended row must never be turned ON.
 */
export async function setLineNotify(sessionId: string, on: boolean): Promise<void> {
  const rows = check(await db().from("sessions").update({ line_notify: on }).eq("id", sessionId).neq("status", "ended").select("id")) as Row[];
  if (on && !rows.length) throw new HttpError(400, "ก๊วนนี้จบแล้ว");
}

/**
 * + จัดทีมรอ / ✎ แก้ไข: put 4 people (from the queue or on a court, started or รอเริ่ม, even if already in other
 * waiting teams) into a waiting team. With `sides` the organizer's own pairs are kept as given; without, the server
 * splits them into balanced teams. `teamId` null adds a new team at the back of the queue; otherwise that team is
 * replaced.
 */
export async function saveTeam(sessionId: string, teamId: string | null, playerIds: unknown, sides?: { teamA: unknown; teamB: unknown }) {
  if (teamId !== null) assertId(teamId);
  if (!Array.isArray(playerIds) || playerIds.length !== 4 || new Set(playerIds).size !== 4) throw new HttpError(400, "เลือกให้ครบ 4 คน");
  const ids = playerIds.map(String);
  ids.forEach(assertId);
  const [players, history] = await Promise.all([loadPlayers(sessionId), loadHistory(sessionId)]);
  const four = ids.map((id) => players.find((p) => p.playerId === id));
  if (four.some((p) => !p || !canReserve(p))) throw new HttpError(400, "เลือกได้เฉพาะคนที่รอคิว หรืออยู่ในคอร์ท");
  if (four.some((p) => p!.points === null)) throw new HttpError(400, "มีคนที่ยังไม่มีระดับ ตั้งระดับก่อน");
  // Sides are all-or-nothing: none -> balanced split; anything else (one side only, null, wrong size) is deliberately a
  // 400 rather than a silent fallback to the balanced split.
  const split =
    sides && (sides.teamA !== undefined || sides.teamB !== undefined)
      ? manualSplit(ids, sides.teamA, sides.teamB)
      : bestSplit(four.map((p) => ({ playerId: p!.playerId, points: p!.points })), buildHistory(history));
  const ok = check(await db().rpc("set_queue_team", { p_session: sessionId, p_team: teamId, p_team_a: split.teamA, p_team_b: split.teamB })) as string | null;
  if (!ok) throw new HttpError(409, BUSY);
  await autoFill(sessionId);
}

/** The organizer's own pairs: 2 + 2 valid ids that are exactly the 4 picked. */
function manualSplit(ids: string[], teamA: unknown, teamB: unknown) {
  const bad = () => new HttpError(400, "จัดทีมละ 2 คนให้ครบ");
  if (!Array.isArray(teamA) || !Array.isArray(teamB) || teamA.length !== 2 || teamB.length !== 2) throw bad();
  const a = teamA.map(String);
  const b = teamB.map(String);
  const all = new Set([...a, ...b]);
  if (all.size !== 4 || ids.some((id) => !all.has(id))) throw bad();
  [...a, ...b].forEach(assertId);
  return { teamA: a, teamB: b };
}

/** ▲ / ▼: swap a waiting team with its neighbour. */
export async function moveQueueTeam(sessionId: string, teamId: string, dir: number) {
  assertId(teamId);
  const teams = await loadTeams(sessionId);
  const order = moveTeam(teams.map((t) => t.id), teamId, dir < 0 ? -1 : 1);
  if (!order) return;
  await Promise.all(order.map((id, i) => db().from("queue_teams").update({ position: i + 1 }).eq("id", id).eq("session_id", sessionId)));
}

/** ลบ: delete a waiting team; its people stay in the normal queue. */
export async function deleteQueueTeam(sessionId: string, teamId: string) {
  assertId(teamId);
  check(await db().from("queue_teams").delete().eq("id", teamId).eq("session_id", sessionId));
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
  await setSPIf(pin.id, ["waiting", "resting"], { status: "playing", arrived: true });
  const moved = check(
    await db().from("match_players").update({ player_id: inPlayerId }).eq("match_id", matchId).eq("player_id", outPlayerId).select("player_id"),
  ) as Row[];
  if (!moved.length) {
    await setSP(pin.id, { status: pin.status, queued_at: pin.queuedAt }); // undo, match changed under us
    throw new HttpError(409, BUSY);
  }
  // swapped into a รอเริ่ม game: only the incoming player is newly placed (a started game sends nothing)
  if (live.started === false) notifyLater(sessionId, matchId, [inPlayerId]);
  // the incoming player keeps their planned waiting teams; those teams are skipped until they are free again
  // still in a game on another court (was lined up here from a waiting team): stays there, not back to the queue
  const stillOnCourt = (await loadLiveMatches(sessionId)).some((m) => m.match_players.some((x) => x.player_id === outPlayerId));
  if (stillOnCourt) return;
  // the one swapped out takes the incoming player's place in the queue
  await setSP(pout.id, { status: "waiting", queued_at: pin.status === "waiting" ? pin.queuedAt : new Date().toISOString() });
}

export async function setResting(sessionId: string, spId: string, resting: boolean) {
  const players = await loadPlayers(sessionId);
  const p = players.find((x) => x.id === spId);
  if (!p) throw new HttpError(404, "ไม่พบผู้เล่น");
  if (resting) {
    // on a court still รอเริ่ม: hand the slot to the next free ready player, or cancel that game when nobody is free
    const [live, teams] = await Promise.all([loadLiveMatches(sessionId), loadTeams(sessionId)]);
    const games = live.map((m) => ({ id: m.id, courtNo: m.court_no, started: m.started !== false, playerIds: m.match_players.map((x) => x.player_id) }));
    const plan = restPlan(p.playerId, games, players.map((x) => toQueue(x)), queuedIds(teams));
    if (plan.kind === "reject") throw new HttpError(400, "ผู้เล่นกำลังเล่นอยู่ รอจบเกมก่อน");
    if (plan.kind === "swap") await swapPlayer(sessionId, plan.matchId, p.playerId, plan.inPlayerId);
    if (plan.kind === "cancel") await finishMatch(sessionId, plan.matchId, "cancelled");
    await setSPIf(spId, ["waiting", "resting"], { status: "resting" });
    await dropReservation(sessionId, p.playerId); // each of their waiting teams becomes incomplete; topped up from the queue later
    if (plan.kind === "cancel") await fillCourts(sessionId, [plan.courtNo]);
  } else {
    if (p.status === "playing") throw new HttpError(400, "ผู้เล่นกำลังเล่นอยู่ รอจบเกมก่อน");
    await setSPIf(spId, ["resting", "waiting"], { status: "waiting", arrived: true, queued_at: new Date().toISOString() });
    await autoFill(sessionId);
  }
}

/** เปลี่ยนระดับ: this ก๊วน only (session_players), from this ก๊วน's level list. */
export async function setLevel(sessionId: string, spId: string, level: string) {
  if (!isSessionLevel(await loadLevels(sessionId), level)) throw new HttpError(400, "ระดับไม่ถูกต้อง");
  const p = (await loadPlayers(sessionId)).find((x) => x.id === spId);
  if (!p) throw new HttpError(404, "ไม่พบผู้เล่น");
  await setSP(spId, { level });
  await autoFill(sessionId);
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
  await setSPIf(spId, ["left", "resting"], { status: "waiting", arrived: true, queued_at: new Date().toISOString() });
  await autoFill(sessionId);
}

/** Add saved players (by id) and/or a brand-new player to the session. */
/**
 * Add saved players (by id) and/or a brand-new player to the session. Levels are per ก๊วน: the typed-in player gets
 * the level picked here; a saved player gets the level they picked when registering for THIS ก๊วน, else none.
 */
export async function addToSession(user: Organizer, sessionId: string, input: { playerIds?: string[]; nickname?: string; level?: string }) {
  const ids = [...(input.playerIds ?? [])];
  const levels = await loadLevels(sessionId);
  const picked = new Map<string, string>();
  if (input.nickname) {
    const nickname = input.nickname.trim().slice(0, 40);
    if (!nickname) throw new HttpError(400, "กรุณาใส่ชื่อ");
    if (!isSessionLevel(levels, input.level)) throw new HttpError(400, "กรุณาเลือกระดับ");
    const existing = check(await db().from("players").select("id").eq("organizer_id", user.id).eq("nickname", nickname).maybeSingle()) as Row | null;
    const id = existing ? (existing.id as string) : ((check(await db().from("players").insert({ organizer_id: user.id, nickname }).select("id").single()) as Row).id as string);
    ids.push(id);
    picked.set(id, input.level);
  }
  if (!ids.length) return;
  const saved = check(await db().from("players").select("id,level,level_session_id").eq("organizer_id", user.id).in("id", ids)) as Row[];
  const already = new Set((await loadPlayers(sessionId)).map((p) => p.playerId));
  await insertSessionPlayers(
    sessionId,
    (saved as unknown as RosterLevel[]).filter((p) => !already.has(p.id)),
    levels,
    picked,
  );
  await autoFill(sessionId);
}

/** The organizer's own roster player (linked by their organizer LINE id), for "ลงเล่น" on their OWN ก๊วน only. */
export interface OrganizerSelf {
  name: string;
  picture: string | null;
  playerId: string | null;
}

export async function organizerSelf(user: Organizer, session: Row): Promise<OrganizerSelf | null> {
  if (session.organizer_id !== user.id) return null; // super admin viewing someone else's ก๊วน: not offered
  const mine = check(await db().from("players").select("id,nickname").eq("organizer_id", user.id).eq("line_user_id", user.line_user_id).maybeSingle()) as Row | null;
  return { name: ((mine?.nickname as string) ?? user.display_name ?? "").slice(0, 40), picture: user.picture_url, playerId: (mine?.id as string) ?? null };
}

/**
 * ลงเล่น: the organizer adds themself to their own ก๊วน without a player login. Finds or creates their roster player
 * (line_user_id = their organizer LINE id, so the share page recognises them later), then adds them like any organizer
 * add (ไม่พร้อม, the level picked, no cap). Already in this ก๊วน (even removed/left): unchanged, use กลับมา as for anyone.
 */
export async function addSelf(user: Organizer, sessionId: string, input: { nickname?: unknown; level?: unknown }): Promise<string> {
  const s = await getOwnedSession(user, sessionId);
  if (s.organizer_id !== user.id) throw new HttpError(403, "ลงเล่นได้เฉพาะก๊วนของคุณเอง");
  const nickname = String(input.nickname ?? "").trim().slice(0, 40);
  if (!nickname) throw new HttpError(400, "กรุณาใส่ชื่อ");
  const levels = sessionLevels(s.levels);
  if (!isSessionLevel(levels, input.level)) throw new HttpError(400, "กรุณาเลือกระดับ");
  const cols = "id,nickname,level,level_session_id";
  let mine = check(await db().from("players").select(cols).eq("organizer_id", user.id).eq("line_user_id", user.line_user_id).maybeSingle()) as (RosterLevel & { nickname: string }) | null;
  if (!mine || mine.nickname !== nickname) {
    const taken = check(await db().from("players").select("id").eq("organizer_id", user.id).eq("nickname", nickname).maybeSingle()) as Row | null;
    if (taken) throw new HttpError(400, "ชื่อนี้มีแล้ว");
  }
  if (mine) {
    check(await db().from("players").update({ nickname, picture_url: user.picture_url }).eq("id", mine.id));
  } else {
    mine = check(
      await db()
        .from("players")
        .insert({ organizer_id: user.id, nickname, line_user_id: user.line_user_id, line_name: user.display_name, picture_url: user.picture_url, line_friend: await friendForNewRow(user.line_user_id) })
        .select(cols)
        .single(),
    ) as RosterLevel & { nickname: string };
  }
  await insertSessionPlayers(sessionId, [mine], levels, new Map([[mine.id, input.level]]));
  await autoFill(sessionId);
  return mine.id;
}

/**
 * line_friend for a NEW players row: the LINE login's friend claim when it says true, else inherited from any existing
 * row with the same LINE id (any organizer) that is already a friend. A later follow / unfollow webhook updates it.
 */
async function friendForNewRow(lineUserId: string, claim?: boolean): Promise<boolean> {
  if (claim === true) return true;
  if (!lineConfigured()) return false;
  // Never throws into join / add-self: on any error the row starts as not-a-friend (a follow webhook fixes it later).
  try {
    const { data, error } = await db().from("players").select("id").eq("line_user_id", lineUserId).eq("line_friend", true).limit(1);
    if (error) {
      console.error(`[line] friend inherit failed ${(error as { code?: string }).code ?? "db"}`);
      return false;
    }
    return (data ?? []).length > 0;
  } catch (e) {
    console.error(`[line] friend inherit failed ${e instanceof Error ? e.name : "error"}`);
    return false;
  }
}

/** Self-join only: refuse when the ก๊วน already has SELF_JOIN_CAP players who haven't left. */
async function assertRoomToSelfJoin(sessionId: string) {
  const members = check(await db().from("session_players").select("id").eq("session_id", sessionId).neq("status", "left")) as Row[];
  if (isFull(members.length)) throw new HttpError(409, FULL_ERROR);
}

/** The one way a roster player enters a session (organizer add, share-page register / พร้อม): ไม่พร้อม, per-ก๊วน level. */
async function insertSessionPlayers(sessionId: string, saved: RosterLevel[], levels: string[], picked: Map<string, string>) {
  const rows = saved.map((p) => newSessionPlayerRow(sessionId, p, levels, picked.get(p.id)));
  // unique (session_id, player_id): a double tap never duplicates nor overwrites an existing row (e.g. left)
  if (rows.length) check(await db().from("session_players").upsert(rows, { onConflict: "session_id,player_id", ignoreDuplicates: true }));
}

export async function startSession(sessionId: string) {
  // only the scheduled/ended -> live transition resets wait clocks (a double tap on "start" must not)
  const went = check(await db().from("sessions").update({ status: "live" }).eq("id", sessionId).neq("status", "live").select("id")) as Row[];
  if (went.length) {
    // a new round: nobody has arrived yet (ยังไม่มา) except those already พร้อม before the first start
    check(await db().from("session_players").update({ arrived: false }).eq("session_id", sessionId).in("status", ["resting", "left"]));
    const plan = requeueAtStart(await loadPlayers(sessionId), Date.now());
    await Promise.all(plan.map((x) => db().from("session_players").update({ queued_at: x.queuedAt }).eq("id", x.id).eq("status", "waiting")));
  }
  await fillCourts(sessionId);
}

/** เปิดก๊วนอีกครั้ง: set the new date/times (เลิก must still be ahead, Bangkok time), then go live like start. */
export async function reopenSession(sessionId: string, input: { play_date?: unknown; start_time?: unknown; end_time?: unknown }) {
  const play_date = String(input.play_date ?? "");
  const end_time = String(input.end_time ?? "");
  const start_time = input.start_time ? String(input.start_time) : null;
  if (start_time !== null && !/^\d{2}:\d{2}(:\d{2})?$/.test(start_time)) throw new HttpError(400, "เวลาเริ่มไม่ถูกต้อง");
  const err = reopenError(play_date, end_time, Date.now());
  if (err) throw new HttpError(400, err);
  check(await db().from("sessions").update({ play_date, start_time, end_time }).eq("id", sessionId).eq("status", "ended"));
  await startSession(sessionId);
}

/** รีเซ็ตแรงค์ก๊วนนี้ (organizer only, checked by the route): from now on only games ending later count. */
export async function resetRank(sessionId: string) {
  check(await db().from("sessions").update({ rank_reset_at: new Date().toISOString() }).eq("id", sessionId));
}

/**
 * ปิดก๊วน: end/cancel live games, clear waiting teams, mark ended, then everyone not `left` becomes ไม่พร้อม so a
 * reopen never puts people on court from a stale พร้อม. Same as the auto_close_stale SQL (pg_cron).
 */
export async function endSession(sessionId: string) {
  for (const m of await loadLiveMatches(sessionId)) await finishMatch(sessionId, m.id, m.started === false ? "cancelled" : "finished");
  check(await db().from("queue_teams").delete().eq("session_id", sessionId));
  check(await db().from("sessions").update({ status: "ended", line_notify: false }).eq("id", sessionId));
  check(await db().from("session_players").update({ status: statusAfterClose("waiting") }).eq("session_id", sessionId).neq("status", "left"));
}

export async function updateSettings(sessionId: string, patch: { courts?: number; court_numbers?: unknown; total_price?: number; name?: string; location?: string | null; play_date?: string; start_time?: string | null; end_time?: string | null }) {
  const clean: Row = {};
  if (patch.court_numbers !== undefined) {
    // add / close / renumber freely (saved ascending); a court with a game (playing or รอเริ่ม) must stay in the list.
    // Checked here for the message, then again under the session lock by set_court_numbers (a claim may race us).
    const r = parseCourtNumbers(patch.court_numbers);
    if (!r.ok) throw new HttpError(400, r.error);
    const live = await loadLiveMatches(sessionId);
    const pre = blockedCourts(r.numbers, live.map((m) => m.court_no));
    if (pre.length) throw new HttpError(400, blockedError(pre));
    const blocked = check(await db().rpc("set_court_numbers", { p_session: sessionId, p_numbers: r.numbers })) as number[] | null;
    if (blocked?.length) throw new HttpError(400, blockedError(blocked));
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
  if (!SHARE_CODE_RE.test(code)) return null;
  const s = check(await db().from("sessions").select(SESSION_COLS).eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) return null;
  return buildState(s);
}

/** Who is looking at a share page: LINE player account (+ their roster entry for this organizer) and/or the organizer. */
export async function viewerFor(code: string, account: LineProfile | null, organizer: Organizer | null): Promise<Viewer> {
  const none: Viewer = { account: account && { name: account.name, picture: account.picture }, player: null, isOrganizer: false, addFriendUrl: addFriendUrl() };
  if (!SHARE_CODE_RE.test(code)) return none;
  const s = check(await db().from("sessions").select("id,organizer_id,levels").eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) return none;
  const isOrganizer = !!organizer && (organizer.id === s.organizer_id || organizer.role === "super_admin");
  if (!account) return { ...none, isOrganizer };
  const p = check(
    await db().from("players").select("id,nickname,level,level_session_id,line_friend").eq("organizer_id", s.organizer_id as string).eq("line_user_id", account.lineId).maybeSingle(),
  ) as Row | null;
  if (!p) return { ...none, isOrganizer };
  const sp = check(await db().from("session_players").select("level").eq("session_id", s.id as string).eq("player_id", p.id as string).maybeSingle()) as Row | null;
  const level = sp ? ((sp.level as string | null) ?? null) : registeredLevel(p as unknown as RosterLevel, s.id as string, sessionLevels(s.levels));
  return { ...none, isOrganizer, player: { playerId: p.id as string, nickname: p.nickname as string, level, lineFriend: p.line_friend === true } };
}

/**
 * ลงทะเบียนเล่นก๊วนนี้: put this LINE account in the session organizer's roster (players) with its nickname and the
 * level picked from THIS ก๊วน's list, and add them to this ก๊วน as ไม่พร้อม (they press พร้อม when they arrive).
 * Already in the roster: just added to this ก๊วน. Removed by the organizer (left) / ก๊วนจบแล้ว: not added.
 */
export async function registerPlayer(code: string, account: LineProfile, input: { nickname?: unknown; level?: unknown }) {
  if (!SHARE_CODE_RE.test(code)) throw new HttpError(404, "ไม่พบก๊วน");
  const nickname = String(input.nickname ?? "").trim().slice(0, 40);
  if (!nickname) throw new HttpError(400, "กรุณาใส่ชื่อเล่น");
  const s = check(await db().from("sessions").select("id,organizer_id,levels,status").eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) throw new HttpError(404, "ไม่พบก๊วน");
  const levels = sessionLevels(s.levels);
  if (!isSessionLevel(levels, input.level)) throw new HttpError(400, "กรุณาเลือกระดับ");
  const org = s.organizer_id as string;
  const sid = s.id as string;
  const cols = "id,level,level_session_id";
  let mine = check(await db().from("players").select(cols).eq("organizer_id", org).eq("line_user_id", account.lineId).maybeSingle()) as RosterLevel | null;
  const ended = s.status === "ended";
  if (mine) {
    const sp = check(await db().from("session_players").select("status").eq("session_id", sid).eq("player_id", mine.id).maybeSingle()) as Row | null;
    if (sp?.status === "left") throw new HttpError(403, LEFT_ERROR);
    if (!sp && !ended) await assertRoomToSelfJoin(sid);
  } else {
    if (!ended) await assertRoomToSelfJoin(sid); // full: refuse before creating the roster player
    const taken = check(await db().from("players").select("id").eq("organizer_id", org).eq("nickname", nickname).maybeSingle()) as Row | null;
    if (taken) throw new HttpError(400, "ชื่อเล่นนี้มีในก๊วนแล้ว ลองชื่ออื่น");
    mine = check(
      await db()
        .from("players")
        .insert({ organizer_id: org, nickname, level: input.level, level_session_id: sid, line_user_id: account.lineId, line_name: account.name, picture_url: account.picture, line_friend: await friendForNewRow(account.lineId, account.friend) })
        .select(cols)
        .single(),
    ) as RosterLevel;
  }
  if (ended) return; // roster only: an ended ก๊วน takes no new players
  await insertSessionPlayers(sid, [mine], levels, new Map([[mine.id, input.level]]));
}

export interface ProfileGang {
  sessionId: string;
  name: string;
  playDate: string;
  status: SessionInfo["status"];
  shareCode: string;
  rank: RankEntry | null;
  recent: FinishedGame[];
  me: string;
}

/** Profile: one card per session this LINE account played in (any organizer), newest first. Stats respect rank_reset_at. */
export async function profileGangs(lineId: string): Promise<ProfileGang[]> {
  const mine = check(await db().from("players").select("id").eq("line_user_id", lineId)) as Row[];
  if (!mine.length) return [];
  const ids = mine.map((p) => p.id as string);
  const sps = check(await db().from("session_players").select("session_id,player_id").in("player_id", ids)) as Row[];
  const out: ProfileGang[] = [];
  for (const sp of sps) {
    const st = await stateBySessionId(sp.session_id as string);
    const me = sp.player_id as string;
    const rank = [...st.rank.ranked, ...st.rank.unranked].find((r) => r.playerId === me) ?? null;
    const recent = st.history.filter((g) => g.winner && [...g.teamA, ...g.teamB].some((p) => p.playerId === me)).slice(0, 5);
    out.push({ sessionId: st.session.id, name: st.session.name, playDate: st.session.play_date, status: st.session.status, shareCode: st.session.share_code, rank, recent, me });
  }
  return out.sort((a, b) => b.playDate.localeCompare(a.playDate));
}

/** Share page: a logged-in player sets their OWN พร้อม / ไม่พร้อม in this session (same effect as the organizer's พัก). */
export async function setOwnReady(code: string, viewer: Pick<Viewer, "player">, ready: boolean) {
  if (!SHARE_CODE_RE.test(code)) throw new HttpError(404, "ไม่พบก๊วน");
  const s = check(await db().from("sessions").select("id,organizer_id,levels,status").eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) throw new HttpError(404, "ไม่พบก๊วน");
  if (s.status === "ended") throw new HttpError(400, "ก๊วนนี้จบแล้ว");
  const me = viewer.player?.playerId ?? null;
  const sp = me ? (await loadPlayers(s.id as string)).find((p) => p.playerId === me) : undefined;
  const started = !!me && (await loadLiveMatches(s.id as string)).some((m) => m.started !== false && m.match_players.some((x) => x.player_id === me));
  const d = ownStatusChange(me, sp, ready, started);
  if (!d.ok) throw new HttpError(d.status, d.error);
  if (d.ok && d.join) {
    // in the roster but not in this ก๊วน yet: join like an organizer add (ไม่พร้อม, per-ก๊วน level), then พร้อม
    const p = check(await db().from("players").select("id,level,level_session_id").eq("id", me!).eq("organizer_id", s.organizer_id as string).maybeSingle()) as RosterLevel | null;
    if (!p) throw new HttpError(401, "เข้า LINE และลงทะเบียนก่อน");
    await assertRoomToSelfJoin(s.id as string);
    await insertSessionPlayers(s.id as string, [p], sessionLevels(s.levels), new Map());
    const joined = (await loadPlayers(s.id as string)).find((x) => x.playerId === me);
    if (!joined) throw new HttpError(500, "เข้าก๊วนไม่สำเร็จ ลองใหม่");
    if (joined.status === "left") throw new HttpError(403, LEFT_ERROR);
    await setResting(s.id as string, joined.id, false);
    return;
  }
  if (d.change) await setResting(s.id as string, sp!.id, !ready);
}

/**
 * Share page ไม่ไหวเลี้ยว: the player goes home (status left, even with 0 games, so they can't rejoin themselves).
 * Leaves the queue / waiting team / a รอเริ่ม court exactly like going ไม่พร้อม (refill included), then left.
 * Only the organizer's กลับมา brings them back.
 */
export async function setOwnHome(code: string, viewer: Pick<Viewer, "player">) {
  if (!SHARE_CODE_RE.test(code)) throw new HttpError(404, "ไม่พบก๊วน");
  const s = check(await db().from("sessions").select("id,status").eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) throw new HttpError(404, "ไม่พบก๊วน");
  if (s.status === "ended") throw new HttpError(400, "ก๊วนนี้จบแล้ว");
  const sid = s.id as string;
  const me = viewer.player?.playerId ?? null;
  const sp = me ? (await loadPlayers(sid)).find((p) => p.playerId === me) : undefined;
  const started = !!me && (await loadLiveMatches(sid)).some((m) => m.started !== false && m.match_players.some((x) => x.player_id === me));
  const d = ownHomeChange(me, sp, started);
  if (!d.ok) throw new HttpError(d.status, d.error);
  if (!d.change) return;
  await setResting(sid, sp!.id, true);
  await setSPIf(sp!.id, ["resting"], { status: "left" });
}

/** Court actions shared by the organizer page and the helper page (see HELPER_ACTIONS). false = not a court action. */
export async function runCourtAction(id: string, b: Record<string, unknown>): Promise<boolean> {
  if (!isHelperAction(b.type)) return false;
  switch (b.type) {
    case "fill":
      await fillCourts(id);
      break;
    case "end_match":
      await endMatch(id, String(b.matchId), b.winner);
      break;
    case "set_winner":
      await setWinner(id, String(b.matchId), b.winner);
      break;
    case "deal":
      await dealCourt(id, Number(b.court));
      break;
    case "start_game":
      await startGame(id, String(b.matchId));
      break;
    case "cancel_game":
      await cancelGame(id, String(b.matchId));
      break;
    case "team_save":
      await saveTeam(id, b.teamId ? String(b.teamId) : null, b.playerIds, { teamA: b.teamA, teamB: b.teamB });
      break;
    case "team_move":
      await moveQueueTeam(id, String(b.teamId), Number(b.dir));
      break;
    case "team_delete":
      await deleteQueueTeam(id, String(b.teamId));
      break;
    case "swap":
      await swapPlayer(id, String(b.matchId), String(b.outPlayerId), String(b.inPlayerId));
      break;
  }
  return true;
}

/** Organizer: turn 🛠 ผู้ช่วย on / off for a member of this ก๊วน (LINE-linked, not gone home). */
export async function setHelper(sessionId: string, spId: string, on: boolean) {
  const p = (await loadPlayers(sessionId)).find((x) => x.id === spId);
  const err = grantError(p, on);
  if (err) throw new HttpError(p ? 400 : 404, err);
  await setSP(spId, { helper: on });
}

/**
 * /s/[code]/manage: the session a logged-in LINE player may run as 🛠 ผู้ช่วย. Checked on every request: logged in,
 * in this ก๊วน's roster, in this ก๊วน, not left, helper flag on.
 */
export async function helperSession(code: string, account: LineProfile | null): Promise<Row> {
  if (!account) throw new HttpError(401, "กรุณาเข้า LINE");
  if (!SHARE_CODE_RE.test(code)) throw new HttpError(404, "ไม่พบก๊วน");
  const s = check(await db().from("sessions").select(SESSION_COLS).eq("share_code", code).maybeSingle()) as Row | null;
  if (!s) throw new HttpError(404, "ไม่พบก๊วน");
  const p = check(await db().from("players").select("id").eq("organizer_id", s.organizer_id as string).eq("line_user_id", account.lineId).maybeSingle()) as Row | null;
  const sp = p ? (check(await db().from("session_players").select("status,helper").eq("session_id", s.id as string).eq("player_id", p.id as string).maybeSingle()) as { status: string; helper: boolean } | null) : null;
  if (!isActiveHelper(sp)) throw new HttpError(403, NOT_HELPER);
  return s;
}

