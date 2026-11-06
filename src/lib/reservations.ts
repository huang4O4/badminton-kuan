/**
 * Waiting teams ("ทีมรอ") may include players who are still in a started game on another court.
 * When the reserved court frees up the team goes on it as รอเริ่ม anyway; ▶ เริ่มเกม stays locked until
 * those players' other game ends (or the organizer taps a name and swaps someone in).
 * A player is therefore in at most one started match plus at most one not-started match.
 * Pure helpers (no I/O) shared by the engine and the UI.
 */

export type LiveRow = { id: string; court_no: number; started: boolean; match_players: { player_id: string }[] };

/** player -> court of the started game they are in. */
export function startedCourtOf(live: LiveRow[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of live) if (x.started !== false) for (const mp of x.match_players) m.set(mp.player_id, x.court_no);
  return m;
}

/** Players already sitting in some รอเริ่ม (not-started) match. */
export function inNotStarted(live: LiveRow[]): Set<string> {
  const s = new Set<string>();
  for (const x of live) if (x.started === false) for (const mp of x.match_players) s.add(mp.player_id);
  return s;
}

/** For one not-started match: its players who are still in a started game elsewhere, with that court. */
export function busyInMatch(live: LiveRow[], matchId: string): { playerId: string; courtNo: number }[] {
  const m = live.find((x) => x.id === matchId);
  if (!m || m.started !== false) return [];
  const on = startedCourtOf(live);
  return m.match_players.filter((mp) => on.has(mp.player_id)).map((mp) => ({ playerId: mp.player_id, courtNo: on.get(mp.player_id)! }));
}

/**
 * Who may be put in a waiting team: waiting players, or players in a started game who are not already
 * lined up in a รอเริ่ม match. Mirrors the check in the set_reservation / claim_court SQL functions.
 */
export function canReserve(p: { playerId: string; status: string }, live: LiveRow[]): boolean {
  if (p.status === "waiting") return true;
  if (p.status !== "playing") return false;
  return startedCourtOf(live).has(p.playerId) && !inNotStarted(live).has(p.playerId);
}

/** "รอ เมย์, แบงค์ เล่นจบ หรือแตะชื่อเพื่อเปลี่ยน" */
export function busyHint(names: string[]): string {
  return `รอ ${names.join(", ")} เล่นจบ หรือแตะชื่อเพื่อเปลี่ยน`;
}

/**
 * Picker groups for a waiting team (`teamId` null = a new team): the queue first, then players in each started
 * game. People in another waiting team, or already in a รอเริ่ม match, are left out.
 */
export function reservableGroups<T extends { playerId: string; status: string; queuedTeam: string | null }>(
  queue: T[],
  courts: { courtNo: number; match: null | { started: boolean; teamA: T[]; teamB: T[] } }[],
  teamId: string | null,
): { label: string; players: T[] }[] {
  const ok = (p: T) => !p.queuedTeam || p.queuedTeam === teamId;
  const waitingIds = new Set<string>();
  for (const c of courts) if (c.match && !c.match.started) for (const p of [...c.match.teamA, ...c.match.teamB]) waitingIds.add(p.playerId);
  const groups = [{ label: "รอคิว", players: queue.filter((p) => p.status === "waiting" && ok(p)) }];
  for (const c of courts) {
    if (!c.match?.started) continue;
    const ps = [...c.match.teamA, ...c.match.teamB].filter((p) => ok(p) && !waitingIds.has(p.playerId));
    if (ps.length) groups.push({ label: `กำลังเล่นคอร์ท ${c.courtNo}`, players: ps });
  }
  return groups;
}

/** player -> court of the live match (started or รอเริ่ม) they are on. */
export function liveCourtOf(live: LiveRow[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of live) for (const mp of x.match_players) if (!m.has(mp.player_id) || x.started !== false) m.set(mp.player_id, x.court_no);
  return m;
}

/** "รอ บอล (คอร์ท 1)" / "รอ บอล, ต้า (คอร์ท 1, 2)" for a skipped waiting team. */
export function skipLabel(busy: { name: string; courtNo: number }[]): string {
  const courts = [...new Set(busy.map((b) => b.courtNo))].sort((a, b) => a - b);
  return `รอ ${busy.map((b) => b.name).join(", ")} (คอร์ท ${courts.join(", ")})`;
}
