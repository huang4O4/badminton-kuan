/**
 * พร้อม / ไม่พร้อม. Reuses the session player status: พร้อม = "waiting", ไม่พร้อม = "resting".
 * Pure helpers (no I/O).
 */
import type { SPStatus } from "./types";

/** A player newly added to a session starts ไม่พร้อม until they (or the organizer) switch to พร้อม. */
export const NEW_PLAYER_STATUS: SPStatus = "resting";

/** Faded-list tag for a ไม่พร้อม player: never played here yet = ยังไม่มา, otherwise พัก. */
export const notReadyLabel = (gamesPlayed: number) => (gamesPlayed > 0 ? "😴 พัก" : "ยังไม่มา");

export type OwnStatusDecision = { ok: true; change: boolean } | { ok: false; status: number; error: string };

/**
 * A logged-in player switching their OWN status on the share page. `target` is the session player the request
 * would change; it must be the viewer's own entry. Locked while playing (incl. a court waiting to start).
 */
export function ownStatusChange(viewerPlayerId: string | null, target: { playerId: string; status: SPStatus } | undefined, ready: boolean): OwnStatusDecision {
  if (!viewerPlayerId) return { ok: false, status: 401, error: "เข้า LINE และลงทะเบียนก่อน" };
  if (!target || target.status === "left") return { ok: false, status: 400, error: "ยังไม่อยู่ในก๊วนนี้ · ผู้จัดเป็นคนเพิ่มเข้าคิว" };
  if (target.playerId !== viewerPlayerId) return { ok: false, status: 403, error: "เปลี่ยนได้เฉพาะสถานะของตัวเอง" };
  if (target.status === "playing") return { ok: false, status: 400, error: "ระหว่างเล่นเปลี่ยนไม่ได้ · จบเกมแล้วค่อยกด" };
  const now = target.status === "waiting";
  return { ok: true, change: now !== ready };
}
