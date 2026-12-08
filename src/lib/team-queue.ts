/**
 * V3 shared waiting-team queue ("ทีมถัดไป #1, #2 ..."). Teams are not tied to a court: when any court frees up,
 * the first team whose members are all free goes on it (as รอเริ่ม; the organizer presses ▶). A team with someone
 * still on court is skipped for now but keeps its place. With no ready team the next balanced 4 come from everyone
 * (waiting players and players still in a started game, see pickFromEveryone), never taking anyone who is lined up in a
 * team; a group with someone still playing goes on as รอเริ่ม and waits for them. Pure helpers (no I/O).
 */
import { pickForCourt, type History, type QueuePlayer, type Split } from "./pairing";

export interface QueueTeam {
  id: string;
  teamA: string[];
  teamB: string[];
}

/** Everyone lined up in some waiting team. */
export function queuedIds(teams: QueueTeam[]): Set<string> {
  return new Set(teams.flatMap((t) => [...t.teamA, ...t.teamB]));
}

/** All members still in the session are waiting (free). Members who rested/left were already taken out of the team. */
export function teamIsReady<T extends QueuePlayer>(team: QueueTeam, players: T[]): boolean {
  const byId = new Map(players.map((p) => [p.playerId, p]));
  const members = [...team.teamA, ...team.teamB].map((id) => byId.get(id)).filter((p): p is T => !!p);
  return members.length > 0 && members.every((p) => p.status === "waiting");
}

/**
 * Who goes on the next free court: the first ready team (an incomplete one is topped up from the free queue),
 * else the next balanced 4 from everyone not in any team (may include players still on another court). null when nobody can go.
 */
export function pickNext<T extends QueuePlayer>(
  players: T[],
  teams: QueueTeam[],
  history: History,
  rng?: () => number,
): { teamId: string | null; split: Split } | null {
  const all = queuedIds(teams);
  for (const t of teams) {
    if (!teamIsReady(t, players)) continue;
    // gaps are filled only from people in no team (the team's own members are kept via the reservation)
    const split = pickForCourt(players, all, t, history, rng);
    if (split) return { teamId: t.id, split };
  }
  const split = pickForCourt(players, all, null, history, rng);
  return split ? { teamId: null, split } : null;
}

/** Drop only the claimed team; other teams (even ones sharing a player) are kept as they are. */
export function withoutClaimed(teams: QueueTeam[], teamId: string | null): QueueTeam[] {
  return teamId ? teams.filter((t) => t.id !== teamId) : teams;
}

/** Swap a team with its neighbour. Returns the new order of ids, or null when it cannot move. */
export function moveTeam(order: string[], id: string, dir: -1 | 1): string[] | null {
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return null;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
