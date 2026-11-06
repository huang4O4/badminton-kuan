import type { CourtView, QueueTeamView, SessionPlayerView } from "./types";

/**
 * Who enters `court` after its current game ends, for the confirm text: the first waiting team that will be free
 * (ready now, or only waiting for people on this very court), else the next auto pick.
 */
export function nextUpText(court: CourtView, teams: QueueTeamView[], nextAuto: string[], players: SessionPlayerView[]): string {
  const t = teams.find((x) => x.ready || (x.busy.length > 0 && x.busy.every((b) => b.courtNo === court.courtNo)));
  if (t) {
    const names = [...t.teamA, ...t.teamB].map((p) => p.nickname);
    const missing = 4 - names.length;
    return `ทีมถัดไป #${t.no}: ${names.join(" · ")}${missing > 0 ? ` (ขาด ${missing} คน ระบบเติมจากคิว)` : ""}`;
  }
  if (nextAuto.length === 4) {
    const byId = new Map(players.map((p) => [p.playerId, p.nickname]));
    return `คู่ถัดไป: ${nextAuto.map((id) => byId.get(id) ?? "?").join(" · ")}`;
  }
  return "คู่ถัดไป: ระบบจะจัดจากคิว (รวม 4 คนที่เพิ่งจบ)";
}
