/**
 * "Where am I?" for the share page status card. Pure (no I/O).
 * Order: not in the ก๊วน / went home → on a court (กำลังเล่น before รอเริ่ม) → ไม่พร้อม → in a waiting team (lowest no)
 * → in the player queue → ready but not placed yet.
 */
import type { CourtView, SessionState } from "./types";

export type MyStatus =
  | { kind: "none" }
  | { kind: "home" }
  | { kind: "court"; courtNo: number; label: number; started: boolean; waitingFor: { playerId: string; courtNo: number }[] }
  | { kind: "resting"; arrived: boolean }
  | { kind: "team"; no: number; ready: boolean; waitingFor: { playerId: string; courtNo: number }[] }
  | { kind: "queue"; n: number }
  | { kind: "waiting" };

type StateLike = Pick<SessionState, "players" | "courts" | "teams" | "queue">;

const inMatch = (c: Pick<CourtView, "match">, playerId: string) => !!c.match && [...c.match.teamA, ...c.match.teamB].some((p) => p.playerId === playerId);

/**
 * The courts I am on, the one I am playing on (started) first. A player may be in a started game on one court and
 * already lined up รอเริ่ม on another (courts mix), and the courts are listed by number, so the first match in list
 * order can be the next court (e.g. รอเริ่ม on 2 while playing on 3): never pick by list position.
 */
export function myCourts<C extends Pick<CourtView, "match">>(courts: C[], playerId: string): C[] {
  const mine = courts.filter((c) => inMatch(c, playerId));
  return [...mine.filter((c) => c.match!.started), ...mine.filter((c) => !c.match!.started)];
}

/** The court I'm on first (started before รอเริ่ม), then the rest in their existing order. */
export function myCourtsFirst<C extends Pick<CourtView, "match">>(courts: C[], playerId: string | undefined): C[] {
  if (!playerId) return courts;
  return [...myCourts(courts, playerId), ...courts.filter((c) => !inMatch(c, playerId))];
}

export function myStatus(st: StateLike, playerId: string): MyStatus {
  const sp = st.players.find((p) => p.playerId === playerId);
  if (!sp) return { kind: "none" };
  if (sp.status === "left") return { kind: "home" };
  const has = (ps: { playerId: string }[]) => ps.some((p) => p.playerId === playerId);
  const court = myCourts(st.courts, playerId)[0];
  if (court?.match) {
    return {
      kind: "court",
      courtNo: court.courtNo,
      label: court.label,
      started: court.match.started,
      waitingFor: court.match.started ? [] : court.match.busy.filter((b) => b.playerId !== playerId),
    };
  }
  if (sp.status === "resting") return { kind: "resting", arrived: sp.arrived };
  const team = st.teams.filter((t) => has([...t.teamA, ...t.teamB])).sort((a, b) => a.no - b.no)[0];
  if (team) return { kind: "team", no: team.no, ready: team.ready, waitingFor: team.busy.filter((b) => b.playerId !== playerId) };
  // numbered like the คิวผู้เล่น card: only players not lined up in a waiting team
  const n = st.queue.filter((p) => !p.queuedTeams.length).findIndex((p) => p.playerId === playerId) + 1;
  return n > 0 ? { kind: "queue", n } : { kind: "waiting" };
}
