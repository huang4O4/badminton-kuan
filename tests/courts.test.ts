import { describe, expect, it } from "vitest";
import { blockedCourts, courtNumbers, courtOrder, defaultNumbers, duplicateIndexes, nextCourtNumber, parseCourtNumbers, slotToCourt } from "../src/lib/courts";

describe("booked court numbers", () => {
  it("defaults to 1..N and falls back when the saved list does not fit", () => {
    expect(defaultNumbers(3)).toEqual([1, 2, 3]);
    expect(courtNumbers(null, 3)).toEqual([1, 2, 3]);
    expect(courtNumbers([1, 3, 5], 3)).toEqual([1, 3, 5]);
    expect(courtNumbers([1, 3], 3)).toEqual([1, 2, 3]);
  });
  it("returns saved numbers ascending without mutating them (rows saved before the rule)", () => {
    const saved = [3, 4, 5, 2];
    expect(courtNumbers(saved, 4)).toEqual([2, 3, 4, 5]);
    expect(saved).toEqual([3, 4, 5, 2]);
    expect(courtNumbers([10, 9, 2], 3)).toEqual([2, 9, 10]); // numeric, not string, order
  });
  it("＋ suggests one above the highest number", () => {
    expect(nextCourtNumber([1, 2, 3])).toBe(4);
    expect(nextCourtNumber(["3", "4", "5"])).toBe(6);
    expect(nextCourtNumber([1, 3, 5])).toBe(6);
    expect(nextCourtNumber([])).toBe(1);
    expect(nextCourtNumber(["", "2"])).toBe(3);
    expect(nextCourtNumber([998, 999, 1])).toBe(2);
  });
  it("shows courts ascending, never dropping a live game", () => {
    expect(courtOrder([5, 3, 4], [3])).toEqual([3, 4, 5]);
    expect(courtOrder([5], [8, 7, 5])).toEqual([5, 7, 8]);
    expect(courtOrder([3, 5], [4, 4])).toEqual([3, 4, 5]); // an extra live court lands in its place
  });
  it("blocks removing or renumbering a court that has a game", () => {
    expect(blockedCourts([2, 3, 4, 5], [3, 4, 5])).toEqual([]);
    expect(blockedCourts([3, 5], [3, 4])).toEqual([4]);
    expect(blockedCourts([6, 4], [3, 3, 4])).toEqual([3]);
  });
  it("data migration: slot -> booked number, a slot past the list keeps its value", () => {
    expect(slotToCourt([3, 4, 5], 1)).toBe(3);
    expect(slotToCourt([3, 4, 5], 3)).toBe(5);
    expect(slotToCourt([3, 4, 5], 4)).toBe(4);
    expect(slotToCourt([1, 2, 3], 2)).toBe(2);
  });
  it("flags duplicates and rejects bad input", () => {
    expect([...duplicateIndexes(["1", "3", "3"])]).toEqual([1, 2]);
    expect([...duplicateIndexes(["03", "3"])]).toEqual([0, 1]);
    expect(duplicateIndexes(["1", "", ""]).size).toBe(0);
    expect(parseCourtNumbers(["1", "3", "5"])).toEqual({ ok: true, numbers: [1, 3, 5] });
    expect(parseCourtNumbers(["3", "4", "5", "2"])).toEqual({ ok: true, numbers: [2, 3, 4, 5] });
    expect(parseCourtNumbers(["10", "9", "02"])).toEqual({ ok: true, numbers: [2, 9, 10] });
    expect(parseCourtNumbers([1, 3, 3])).toEqual({ ok: false, error: "เลขคอร์ทซ้ำกัน" });
    expect(parseCourtNumbers(["03", "3"])).toEqual({ ok: false, error: "เลขคอร์ทซ้ำกัน" });
    expect(parseCourtNumbers(["1", "1000"]).ok).toBe(false);
    expect(parseCourtNumbers(["0"]).ok).toBe(false);
    expect(parseCourtNumbers(["a"]).ok).toBe(false);
    expect(parseCourtNumbers([]).ok).toBe(false);
    expect(parseCourtNumbers(Array(11).fill("1")).ok).toBe(false);
  });
});
