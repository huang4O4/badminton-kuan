/** Putting a roster player into a session (organizer add, share-page register, share-page พร้อม). Pure helpers. */
import { isSessionLevel } from "./levels";
import { NEW_PLAYER_STATUS } from "./ready";

export interface RosterLevel {
  id: string;
  level?: unknown;
  level_session_id?: unknown;
}

/** The level a player picked when registering on this ก๊วน's share page (null for any other ก๊วน). */
export function registeredLevel(p: RosterLevel, sessionId: string, levels: string[]): string | null {
  return p.level_session_id === sessionId && isSessionLevel(levels, p.level) ? (p.level as string) : null;
}

/** New session_players row: starts ไม่พร้อม; level = the one picked now, else the one registered for this ก๊วน, else none. */
export function newSessionPlayerRow(sessionId: string, p: RosterLevel, levels: string[], picked?: string) {
  const level = picked && isSessionLevel(levels, picked) ? picked : registeredLevel(p, sessionId, levels);
  return { session_id: sessionId, player_id: p.id, level, status: NEW_PLAYER_STATUS };
}

/** Self-join (share-page register / พร้อม) stops at this many players in the ก๊วน (not counting left). Organizer adds are not capped. */
export const SELF_JOIN_CAP = 200;
export const FULL_ERROR = "ก๊วนเต็มแล้ว · ติดต่อผู้จัด";
export const isFull = (members: number) => members >= SELF_JOIN_CAP;
