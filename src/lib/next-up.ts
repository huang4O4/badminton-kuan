import type { CourtView, SessionPlayerView } from "./types";

/** Who enters `court` after its current game ends: its waiting team, else the next auto pick. For confirm texts. */
export function nextUpText(court: CourtView, nextAuto: string[], players: SessionPlayerView[]): string {
  const w = court.waiting;
  if (w) {
    const names = [...w.teamA, ...w.teamB].map((p) => p.nickname);
    const missing = 4 - names.length;
    return `ทีมรอคอร์ท ${court.courtNo}: ${names.join(" · ")}${missing > 0 ? ` (ขาด ${missing} คน ระบบเติมจากคิว)` : ""}`;
  }
  if (nextAuto.length === 4) {
    const byId = new Map(players.map((p) => [p.playerId, p.nickname]));
    return `คู่ถัดไป: ${nextAuto.map((id) => byId.get(id) ?? "?").join(" · ")}`;
  }
  return "คู่ถัดไป: ระบบจะจัดจากคิว (รวม 4 คนที่เพิ่งจบ)";
}
