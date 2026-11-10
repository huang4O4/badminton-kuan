/**
 * ระดับมือ: each ก๊วน (session) has its own ordered level list, weakest → strongest, set once on สร้างก๊วนใหม่.
 * A level is stored by its name; its pairing points are its place in that list (1..n). Pure helpers (no I/O).
 */
export const DEFAULT_LEVELS = ["ลูกเจี๊ยบ", "ไก่โอ๊ค", "ไก่แจ้", "ไก่ชน"];
export const MIN_LEVELS = 2;
export const MAX_LEVELS = 6;
export const MAX_LEVEL_NAME = 12;

/** A level name (one entry of the ก๊วน's list); null = ยังไม่มีระดับ. */
export type Level = string;

/** The 4 defaults keep their chip colours; extra levels rotate purple, pink, brown, slate (X1..X4 in globals.css). */
const DEFAULT_TONE: Record<string, string> = { ลูกเจี๊ยบ: "BG", ไก่โอ๊ค: "N", ไก่แจ้: "S", ไก่ชน: "P" };
const EXTRA_TONES = ["X1", "X2", "X3", "X4"];

/** The session's list (null / bad data on old rows = the 4 defaults). */
export function sessionLevels(raw: unknown): string[] {
  return Array.isArray(raw) && raw.length >= MIN_LEVELS && raw.every((x) => typeof x === "string") ? (raw as string[]) : DEFAULT_LEVELS;
}

/** Pairing points: place in the list (1 = weakest). null when the player has no level in this ก๊วน. */
export function levelPoints(levels: string[], level: string | null | undefined): number | null {
  const i = level ? levels.indexOf(level) : -1;
  return i < 0 ? null : i + 1;
}

/** CSS tone class for a level chip ("none" = ยังไม่มีระดับ). */
export function levelTone(levels: string[], level: string | null | undefined): string {
  if (!level || !levels.includes(level)) return "none";
  if (DEFAULT_TONE[level]) return DEFAULT_TONE[level];
  const extras = levels.filter((l) => !DEFAULT_TONE[l]);
  return EXTRA_TONES[extras.indexOf(level) % EXTRA_TONES.length];
}

export function isSessionLevel(levels: string[], v: unknown): v is string {
  return typeof v === "string" && levels.includes(v);
}

/** Why `name` cannot be added to `levels` (create form), or null when it can. */
export function addLevelError(levels: string[], name: string): string | null {
  const n = name.trim();
  if (!n) return "ใส่ชื่อระดับ";
  if (n.length > MAX_LEVEL_NAME) return `ชื่อระดับยาวได้ไม่เกิน ${MAX_LEVEL_NAME} ตัวอักษร`;
  if (levels.includes(n)) return "มีระดับนี้แล้ว";
  if (levels.length >= MAX_LEVELS) return `ได้สูงสุด ${MAX_LEVELS} ระดับ`;
  return null;
}

/** Server check of the list sent by สร้างก๊วนใหม่ (missing = the 4 defaults). */
export function parseLevels(raw: unknown): { ok: true; levels: string[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, levels: [...DEFAULT_LEVELS] };
  if (!Array.isArray(raw)) return { ok: false, error: "ระดับมือไม่ถูกต้อง" };
  const out: string[] = [];
  for (const x of raw) {
    const err = addLevelError(out, String(x ?? ""));
    if (err) return { ok: false, error: err };
    out.push(String(x).trim());
  }
  if (out.length < MIN_LEVELS) return { ok: false, error: `ต้องมีอย่างน้อย ${MIN_LEVELS} ระดับ` };
  return { ok: true, levels: out };
}
