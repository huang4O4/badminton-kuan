import { describe, expect, it } from "vitest";
import { EMPTY_SLOTS, moveSide, picked, sidesOf, slotsFrom, toggleSlot } from "../src/lib/team-slots";

describe("ทีมรอ: จัดคู่เอง (slots A1, A2, B1, B2)", () => {
  it("place fills A1, A2, B1, B2 in order; a 5th tap does nothing", () => {
    let s = EMPTY_SLOTS;
    for (const id of ["a", "b", "c", "d"]) s = toggleSlot(s, id);
    expect(s).toEqual(["a", "b", "c", "d"]);
    expect(toggleSlot(s, "e")).toEqual(["a", "b", "c", "d"]);
    expect(sidesOf(s)).toEqual({ teamA: ["a", "b"], teamB: ["c", "d"] });
  });

  it("remove frees that slot; the next pick fills it", () => {
    let s = toggleSlot(toggleSlot(toggleSlot(EMPTY_SLOTS, "a"), "b"), "c");
    s = toggleSlot(s, "a");
    expect(s).toEqual([null, "b", "c", null]);
    expect(picked(s)).toEqual(["b", "c"]);
    expect(toggleSlot(s, "x")).toEqual(["x", "b", "c", null]);
  });

  it("move-side moves to the other side when it has room", () => {
    expect(moveSide(["a", "b", "c", null], "a")).toEqual([null, "b", "c", "a"]);
    expect(moveSide(["a", null, null, "d"], "d")).toEqual(["a", "d", null, null]);
  });

  it("move-side swaps with the first player of a full other side", () => {
    expect(moveSide(["a", "b", "c", "d"], "b")).toEqual(["a", "c", "b", "d"]);
    expect(moveSide(["a", "b", "c", "d"], "d")).toEqual(["d", "b", "c", "a"]);
    expect(moveSide(["a", "b", "c", "d"], "zz")).toEqual(["a", "b", "c", "d"]);
  });

  it("prefill from an existing team", () => {
    const p = (playerId: string) => ({ playerId });
    expect(slotsFrom({ teamA: [p("a"), p("b")], teamB: [p("c"), p("d")] })).toEqual(["a", "b", "c", "d"]);
    expect(slotsFrom({ teamA: [p("a")], teamB: [p("c"), p("d")] })).toEqual(["a", null, "c", "d"]);
    expect(slotsFrom(null)).toEqual(EMPTY_SLOTS);
  });
});
