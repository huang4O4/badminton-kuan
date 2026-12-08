/**
 * จัดทีมรอ เลือกคู่เอง: the 4 slots of a waiting team, in order A1, A2, B1, B2 (null = ว่าง).
 * Pure helpers for ReserveSheet.
 */
export type Slots = readonly (string | null)[];

export const EMPTY_SLOTS: Slots = [null, null, null, null];

/** Prefill from an existing team (each side up to 2). */
export function slotsFrom(team: { teamA: { playerId: string }[]; teamB: { playerId: string }[] } | null): Slots {
  if (!team) return EMPTY_SLOTS;
  const side = (ps: { playerId: string }[]) => [ps[0]?.playerId ?? null, ps[1]?.playerId ?? null];
  return [...side(team.teamA), ...side(team.teamB)];
}

/** Picked player ids, in slot order. */
export const picked = (s: Slots): string[] => s.filter((x): x is string => x !== null);

export const sidesOf = (s: Slots) => ({ teamA: picked(s.slice(0, 2)), teamB: picked(s.slice(2)) });

/** Tap in the list: remove when picked, else put in the next free slot (nothing when all 4 are full). */
export function toggleSlot(s: Slots, id: string): Slots {
  if (s.includes(id)) return s.map((x) => (x === id ? null : x));
  const free = s.indexOf(null);
  return free < 0 ? s : s.map((x, i) => (i === free ? id : x));
}

/** Tap a name in a slot: move to the other side; when that side is full, swap with its first player. */
export function moveSide(s: Slots, id: string): Slots {
  const at = s.indexOf(id);
  if (at < 0) return s;
  const other = at < 2 ? [2, 3] : [0, 1];
  const free = other.find((i) => s[i] === null);
  const out = [...s];
  if (free !== undefined) {
    out[free] = id;
    out[at] = null;
  } else {
    out[at] = s[other[0]];
    out[other[0]] = id;
  }
  return out;
}
