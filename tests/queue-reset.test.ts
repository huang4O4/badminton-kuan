import { describe, expect, it } from "vitest";
import { requeueAtStart } from "../src/lib/queue-reset";

const START = Date.parse("2026-11-05T19:00:00+07:00");
const ago = (min: number) => new Date(START - min * 60000).toISOString();
const waitMin = (iso: string, now: number) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));

describe("wait time resets when a ก๊วน starts", () => {
  const players = [
    { id: "b", status: "waiting", queuedAt: ago(60 * 24) }, // added yesterday while scheduled
    { id: "a", status: "waiting", queuedAt: ago(60 * 24 + 5) },
    { id: "r", status: "resting", queuedAt: ago(300) },
    { id: "l", status: "left", queuedAt: ago(300) },
    { id: "c", status: "waiting", queuedAt: ago(90) },
  ];

  it("every waiting player shows 0 minutes right after start", () => {
    const plan = requeueAtStart(players, START);
    expect(plan.map((x) => x.id).sort()).toEqual(["a", "b", "c"]);
    for (const x of plan) expect(waitMin(x.queuedAt, START)).toBe(0);
  });

  it("keeps the queue order (earliest added first)", () => {
    expect(requeueAtStart(players, START).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("ties keep insertion order and get distinct stamps", () => {
    const same = [{ id: "x", status: "waiting", queuedAt: ago(10) }, { id: "y", status: "waiting", queuedAt: ago(10) }];
    const plan = requeueAtStart(same, START);
    expect(plan.map((x) => x.id)).toEqual(["x", "y"]);
    expect(plan[0].queuedAt < plan[1].queuedAt).toBe(true);
  });

  it("resting / left players are untouched (they get a fresh stamp when they rejoin)", () => {
    expect(requeueAtStart(players, START).some((x) => x.id === "r" || x.id === "l")).toBe(false);
  });
});
