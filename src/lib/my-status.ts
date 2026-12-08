/**
 * "Where am I?" for the share page status card. Pure (no I/O).
 * Order: not in the ก๊วน / went home → on a court (รอเริ่ม or กำลังเล่น) → ไม่พร้อม → in a waiting team (lowest no)
 * → in the player queue → ready but not placed yet.
 */
import type { SessionState } from "./types";

export type MyStatus =
  | { kind: "none" }
  | { kind: "home" }
  | { kind: "court"; courtNo: number; label: number; started: boolean; waitingFor: { playerId: string; courtNo: number }[] }
  | { kind: "resting"; arrived: boolean }
  | { kind: "team"; no: number; ready: boolean; waitingFor: { playerId: string; courtNo: number }[] }
  | { kind: "queue"; n: number }
  | { kind: "waiting" };

type StateLike = Pick<SessionState, "players" | "courts" | "teams" | "queue">;

export function myStatus(st: StateLike, playerId: string): MyStatus {
  const sp = st.players.find((p) => p.playerId === playerId);
  if (!sp) return { kind: "none" };
  if (sp.status === "left") return { kind: "home" };
  const has = (ps: { playerId: string }[]) => ps.some((p) => p.playerId === playerId);
  const court = st.courts.find((c) => c.match && has([...c.match.teamA, ...c.match.teamB]));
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
