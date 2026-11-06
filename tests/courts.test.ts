import { describe, expect, it } from "vitest";
import { courtNumbers, defaultNumbers, duplicateIndexes, labelOf, nextUnused, parseCourtNumbers } from "../src/lib/courts";

describe("booked court numbers", () => {
  it("defaults to 1..N and falls back when the saved list does not fit", () => {
    expect(defaultNumbers(3)).toEqual([1, 2, 3]);
    expect(courtNumbers(null, 3)).toEqual([1, 2, 3]);
    expect(courtNumbers([1, 3, 5], 3)).toEqual([1, 3, 5]);
    expect(courtNumbers([1, 3], 3)).toEqual([1, 2, 3]);
    expect(labelOf([1, 3, 5], 2)).toBe(3);
    expect(labelOf([1, 3, 5], 4)).toBe(4);
  });
  it("＋ adds the next unused number", () => {
    expect(nextUnused([1, 2, 3])).toBe(4);
    expect(nextUnused([1, 3, 5])).toBe(2);
    expect(nextUnused(["2", "3"])).toBe(1);
  });
  it("flags duplicates and rejects bad input", () => {
    expect([...duplicateIndexes(["1", "3", "3"])]).toEqual([1, 2]);
    expect(duplicateIndexes(["1", "", ""]).size).toBe(0);
    expect(parseCourtNumbers(["1", "3", "5"])).toEqual({ ok: true, numbers: [1, 3, 5] });
    expect(parseCourtNumbers([1, 3, 3])).toEqual({ ok: false, error: "เลขคอร์ทซ้ำกัน" });
    expect(parseCourtNumbers(["1", "1000"]).ok).toBe(false);
    expect(parseCourtNumbers(["0"]).ok).toBe(false);
    expect(parseCourtNumbers(["a"]).ok).toBe(false);
    expect(parseCourtNumbers([]).ok).toBe(false);
    expect(parseCourtNumbers(Array(11).fill("1")).ok).toBe(false);
  });
});
