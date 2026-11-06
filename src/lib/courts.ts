/**
 * Booked court numbers ("เลขคอร์ทที่จองได้"). Matches keep using the court slot 1..N (matches.court_no); the
 * session maps each slot to the real number the organizer booked (sessions.court_numbers, slot i -> numbers[i-1]).
 * Sessions without numbers show 1..N. Pure.
 */
export const MAX_COURTS = 10;

export const defaultNumbers = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** The numbers to show for `n` slots: the saved ones when they fit, else 1..N. */
export function courtNumbers(saved: unknown, n: number): number[] {
  return Array.isArray(saved) && saved.length === n && saved.every((x) => Number.isInteger(x)) ? (saved as number[]) : defaultNumbers(n);
}

/** Label of slot `slot` (1-based). */
export const labelOf = (numbers: number[], slot: number) => numbers[slot - 1] ?? slot;

/** Smallest positive number not used yet (for ＋). */
export function nextUnused(numbers: (number | string)[]): number {
  const used = new Set(numbers.map((x) => Number(x)));
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** Indexes (0-based) of inputs whose number appears more than once. */
export function duplicateIndexes(numbers: (number | string)[]): Set<number> {
  const seen = new Map<string, number[]>();
  numbers.forEach((x, i) => {
    const k = String(x).trim();
    if (k) seen.set(k, [...(seen.get(k) ?? []), i]);
  });
  return new Set([...seen.values()].filter((v) => v.length > 1).flat());
}

/** Validate inputs (strings from the form, or numbers). Returns the clean numbers or an error message. */
export function parseCourtNumbers(raw: unknown): { ok: true; numbers: number[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_COURTS) return { ok: false, error: `จำนวนคอร์ท 1-${MAX_COURTS}` };
  const strs = raw.map((x) => String(x ?? "").trim());
  if (strs.some((x) => !/^[0-9]{1,3}$/.test(x) || Number(x) < 1)) return { ok: false, error: "เลขคอร์ทต้องเป็นตัวเลข 1-999" };
  if (duplicateIndexes(strs).size) return { ok: false, error: "เลขคอร์ทซ้ำกัน" };
  return { ok: true, numbers: strs.map(Number) };
}
