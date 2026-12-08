/**
 * Booked court numbers ("เลขคอร์ทที่จองได้"). sessions.court_numbers lists the real numbers the organizer booked, in
 * the organizer's order, and matches.court_no stores that real number (not a position), so adding, closing, reordering
 * or renumbering courts never moves a game. Sessions without numbers show 1..N. Pure.
 */
export const MAX_COURTS = 10;
export const MAX_COURT_NO = 999;

export const defaultNumbers = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** The session's court numbers: the saved ones when they fit, else 1..N. */
export function courtNumbers(saved: unknown, n: number): number[] {
  return Array.isArray(saved) && saved.length === n && saved.every((x) => Number.isInteger(x)) ? (saved as number[]) : defaultNumbers(n);
}

/**
 * Courts to show, in the organizer's order. A court that still has a live game but is not in the list (should not
 * happen: removing it is refused) is appended so that game never disappears.
 */
export function courtOrder(numbers: number[], liveCourts: number[]): number[] {
  const extra = [...new Set(liveCourts.filter((c) => !numbers.includes(c)))].sort((a, b) => a - b);
  return [...numbers, ...extra];
}

/** Courts with a game (playing or รอเริ่ม) that `next` would remove: saving `next` must be refused while non-empty. */
export function blockedCourts(next: number[], liveCourts: number[]): number[] {
  return [...new Set(liveCourts.filter((c) => !next.includes(c)))].sort((a, b) => a - b);
}

export const blockedError = (blocked: number[]) => `คอร์ท ${blocked.join(", ")} มีเกมอยู่ ลบหรือเปลี่ยนเลขไม่ได้ รอจบเกมก่อน`;

/** Suggested number for ＋: one above the highest (so [3,4,5] -> 6); past 999, the smallest unused. */
export function nextCourtNumber(numbers: (number | string)[]): number {
  const used = new Set(numbers.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x >= 1));
  const max = Math.max(0, ...used);
  if (max < MAX_COURT_NO) return max + 1;
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/**
 * One-time data migration (20261208000017_real_court_numbers.sql), kept here to test the rule: a stored slot becomes
 * the booked number of that slot; a slot past the end of the list keeps its value (that is what it was shown as).
 */
export const slotToCourt = (numbers: number[], slot: number) => numbers[slot - 1] ?? slot;

/** Indexes (0-based) of inputs whose number appears more than once. */
export function duplicateIndexes(numbers: (number | string)[]): Set<number> {
  const seen = new Map<string, number[]>();
  numbers.forEach((x, i) => {
    const t = String(x).trim();
    const k = /^[0-9]+$/.test(t) ? String(Number(t)) : t; // "03" and "3" are the same court
    if (k) seen.set(k, [...(seen.get(k) ?? []), i]);
  });
  return new Set([...seen.values()].filter((v) => v.length > 1).flat());
}

/** Validate inputs (strings from the form, or numbers). Returns the clean numbers or an error message. */
export function parseCourtNumbers(raw: unknown): { ok: true; numbers: number[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_COURTS) return { ok: false, error: `จำนวนคอร์ท 1-${MAX_COURTS}` };
  const strs = raw.map((x) => String(x ?? "").trim());
  if (strs.some((x) => !/^[0-9]{1,3}$/.test(x) || Number(x) < 1)) return { ok: false, error: `เลขคอร์ทต้องเป็นตัวเลข 1-${MAX_COURT_NO}` };
  if (duplicateIndexes(strs).size) return { ok: false, error: "เลขคอร์ทซ้ำกัน" };
  return { ok: true, numbers: strs.map(Number) };
}
