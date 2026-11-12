/** 🛠 ผู้ช่วย: what a helper may do, and who counts as one. Pure (no I/O). */

/** The court actions a helper may run (the organizer may too). Everything else is organizer-only. */
export const HELPER_ACTIONS = ["start_game", "cancel_game", "end_match", "set_winner", "deal", "fill", "swap", "team_save", "team_move", "team_delete"] as const;
export type HelperAction = (typeof HELPER_ACTIONS)[number];
export const isHelperAction = (type: unknown): type is HelperAction => (HELPER_ACTIONS as readonly unknown[]).includes(type);

export const NOT_HELPER = "ไม่มีสิทธิ์ผู้ช่วยในก๊วนนี้";

/** A helper right now: in this ก๊วน, not gone home / removed (left), flag on. */
export const isActiveHelper = (sp: { status: string; helper: boolean } | null | undefined) => !!sp && sp.status !== "left" && sp.helper === true;

/** Only a LINE-linked member still in the ก๊วน can be made a helper (they sign in on the share page). Turning off always works. */
export function grantError(sp: { status: string; lineLinked: boolean } | undefined, on: boolean): string | null {
  if (!sp) return "ไม่พบผู้เล่น";
  if (!on) return null;
  if (!sp.lineLinked) return "ให้สิทธิ์ได้เฉพาะคนที่เข้า LINE แล้ว";
  if (sp.status === "left") return "ผู้เล่นกลับบ้านแล้ว";
  return null;
}
