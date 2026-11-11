/**
 * พร้อม / ไม่พร้อม. Reuses the session player status: พร้อม = "waiting", ไม่พร้อม = "resting".
 * Pure helpers (no I/O).
 */
import { sortQueue, type QueuePlayer } from "./pairing";
import type { SPStatus } from "./types";

/** A player newly added to a session starts ไม่พร้อม until they (or the organizer) switch to พร้อม. */
export const NEW_PLAYER_STATUS: SPStatus = "resting";

/** Tag for a ไม่พร้อม player: not arrived since the ก๊วน was opened = ยังไม่มา; arrived then went ไม่พร้อม = พัก. */
export const notReadyLabel = (arrived: boolean) => (arrived ? "😴 พัก" : "ยังไม่มา");

/** Tag for a player who went home (status left: ไม่ไหวเลี้ยว, or removed by the organizer after playing). */
export const HOME_LABEL = "🏠 กลับบ้าน";

export type OwnStatusDecision = { ok: true; change: boolean; join?: true } | { ok: false; status: number; error: string };

/** Went home (status left: ไม่ไหวเลี้ยว or removed by the organizer): only the organizer's กลับมา brings them back. */
export const LEFT_ERROR = "กลับบ้านแล้ว · ให้ผู้จัดกดกลับมาให้ถ้าจะเล่นต่อ";

/**
 * A logged-in player switching their OWN status on the share page. `target` is the session player the request
 * would change; it must be the viewer's own entry. Locked only while they are in a game that has started
 * (กำลังเล่น); on a court still รอเริ่ม they may go ไม่พร้อม (see restPlan).
 */
export function ownStatusChange(
  viewerPlayerId: string | null,
  target: { playerId: string; status: SPStatus } | undefined,
  ready: boolean,
  inStartedGame: boolean,
): OwnStatusDecision {
  if (!viewerPlayerId) return { ok: false, status: 401, error: "เข้า LINE และลงทะเบียนก่อน" };
  if (!target) return ready ? { ok: true, change: true, join: true } : { ok: true, change: false };
  if (target.status === "left") return { ok: false, status: 403, error: LEFT_ERROR };
  if (target.playerId !== viewerPlayerId) return { ok: false, status: 403, error: "เปลี่ยนได้เฉพาะสถานะของตัวเอง" };
  if (inStartedGame) return { ok: false, status: 400, error: "ระหว่างเล่นเปลี่ยนไม่ได้ · จบเกมแล้วค่อยกด" };
  const isReady = target.status === "waiting" || target.status === "playing"; // playing here = on a รอเริ่ม court
  return { ok: true, change: isReady !== ready };
}

/**
 * ไม่ไหวเลี้ยว: a logged-in player sends themself home (status left) from the share page. Only once they've arrived
 * (พร้อม or พัก), never during a started game; already home = no change.
 */
export function ownHomeChange(
  viewerPlayerId: string | null,
  target: { playerId: string; status: SPStatus; arrived: boolean } | undefined,
  inStartedGame: boolean,
): OwnStatusDecision {
  if (!viewerPlayerId) return { ok: false, status: 401, error: "เข้า LINE และลงทะเบียนก่อน" };
  if (!target) return { ok: false, status: 400, error: "ยังไม่อยู่ในก๊วนนี้" };
  if (target.playerId !== viewerPlayerId) return { ok: false, status: 403, error: "เปลี่ยนได้เฉพาะสถานะของตัวเอง" };
  if (target.status === "left") return { ok: true, change: false };
  if (inStartedGame) return { ok: false, status: 400, error: "ระหว่างเล่นเปลี่ยนไม่ได้ · จบเกมแล้วค่อยกด" };
  if (target.status === "resting" && !target.arrived) return { ok: false, status: 400, error: "ยังไม่มา · กดพร้อมเล่นก่อน" };
  return { ok: true, change: true };
}

export interface LiveGame {
  id: string;
  courtNo: number;
  started: boolean;
  playerIds: string[];
}

/**
 * What going ไม่พร้อม does to a player's current games:
 *  - in a started game: refused;
 *  - not on any court: just rest (and leave their waiting team);
 *  - on a รอเริ่ม court: swap in the next free ready player (queue order: fewest games, then longest wait;
 *    never someone lined up in a waiting team), or, when nobody is free, cancel that pending game (the other 3
 *    keep their queue places) and let the court be filled again.
 */
export type RestPlan =
  | { kind: "reject" }
  | { kind: "rest" }
  | { kind: "swap"; matchId: string; inPlayerId: string }
  | { kind: "cancel"; matchId: string; courtNo: number };

export function restPlan<T extends QueuePlayer>(playerId: string, games: LiveGame[], players: T[], inWaitingTeam: Set<string>): RestPlan {
  const mine = games.filter((g) => g.playerIds.includes(playerId));
  if (mine.some((g) => g.started)) return { kind: "reject" };
  const pending = mine[0];
  if (!pending) return { kind: "rest" };
  const onCourt = new Set(games.flatMap((g) => g.playerIds));
  const next = sortQueue(players).find((p) => !inWaitingTeam.has(p.playerId) && !onCourt.has(p.playerId));
  return next ? { kind: "swap", matchId: pending.id, inPlayerId: next.playerId } : { kind: "cancel", matchId: pending.id, courtNo: pending.courtNo };
}

/**
 * Roster label for a player whose status is "playing" (placed on a court): กำลังเล่น only when they are in a game
 * that has started; รอเริ่ม when they are only on a court still waiting to start. Display only.
 */
export function onCourtLabel(courts: { match: null | { started: boolean; teamA: { playerId: string }[]; teamB: { playerId: string }[] } }[], playerId: string): "กำลังเล่น" | "รอเริ่ม" {
  const mine = courts.filter((c) => c.match && [...c.match.teamA, ...c.match.teamB].some((p) => p.playerId === playerId));
  return mine.length && mine.every((c) => !c.match!.started) ? "รอเริ่ม" : "กำลังเล่น";
}

/** ปิดก๊วน (manual or auto-close): everyone still in the ก๊วน becomes ไม่พร้อม; players who left stay left. */
export const statusAfterClose = (status: SPStatus): SPStatus => (status === "left" ? "left" : "resting");
