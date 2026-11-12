import { describe, expect, it } from "vitest";
import { buildHistory, nextAutoFour, pickForCourt, type QueuePlayer } from "../src/lib/pairing";
import { nextUpText } from "../src/lib/next-up";
type Level = "BG" | "N" | "S" | "P";
const PTS: Record<Level, number> = { BG: 1, N: 2, S: 3, P: 4 };
import type { CourtView, QueueTeamView, SessionPlayerView } from "../src/lib/types";

const p = (id: string, level: Level, gamesPlayed = 0, queuedAt = 0, status: QueuePlayer["status"] = "waiting"): QueuePlayer => ({ playerId: id, points: PTS[level], gamesPlayed, queuedAt, status });
const none = buildHistory([]);
const rng = () => 0.5;
const ids = (s: { teamA: string[]; teamB: string[] }) => [...s.teamA, ...s.teamB].sort();

describe("waiting teams (ทีมรอ) per court", () => {
  const pool = [p("a", "P", 0, 1), p("b", "N", 0, 2), p("c", "S", 0, 3), p("d", "BG", 0, 4), p("e", "S", 0, 5), p("f", "N", 0, 6), p("g", "P", 0, 7), p("h", "BG", 0, 8)];

  it("auto pick skips players reserved for any court", () => {
    const reserved = new Set(["a", "b"]);
    expect(nextAutoFour(pool, reserved)!.map((x) => x.playerId)).toEqual(["c", "d", "e", "f"]);
    expect(ids(pickForCourt(pool, reserved, null, none, rng)!)).toEqual(["c", "d", "e", "f"]);
  });

  it("a complete reservation is used exactly as arranged", () => {
    const res = { teamA: ["g", "h"], teamB: ["e", "f"] };
    const s = pickForCourt(pool, new Set(["e", "f", "g", "h"]), res, none, rng)!;
    expect(s.teamA).toEqual(["g", "h"]);
    expect(s.teamB).toEqual(["e", "f"]);
    expect(s.sumA).toBe(5);
    expect(s.sumB).toBe(5);
  });

  it("an incomplete reservation keeps sides and fills the gap from the free queue, balanced", () => {
    // f rested -> dropped from the reservation and no longer waiting
    const p2 = pool.map((x) => (x.playerId === "f" ? { ...x, status: "resting" as const } : x));
    const res = { teamA: ["g", "h"], teamB: ["e"] }; // A = 5, B = 3 -> needs a 2-pointer ideally
    const reserved = new Set(["e", "g", "h", "c"]); // c is reserved for another court, must not be taken
    const s = pickForCourt(p2, reserved, res, none, rng)!;
    expect(s.teamA).toEqual(["g", "h"]);
    expect(s.teamB[0]).toBe("e");
    expect(s.teamB[1]).toBe("a"); // first free in queue order (need 1)
    expect(ids(s)).not.toContain("c");
  });

  it("two missing: tries both slot assignments and picks the most balanced", () => {
    const res = { teamA: ["g"], teamB: ["e"] }; // P(4) vs S(3); next free: a(P4), b(N2)
    const s = pickForCourt(pool, new Set(["g", "e"]), res, none, rng)!;
    expect(s.diff).toBe(1); // g+b=6 vs e+a=7  (g+a=8 vs e+b=5 would be 3)
    expect(s.teamA).toEqual(["g", "b"]);
    expect(s.teamB).toEqual(["e", "a"]);
  });

  it("returns null when the gap cannot be filled", () => {
    const small = [p("a", "P"), p("b", "N"), p("c", "S")];
    expect(pickForCourt(small, new Set(["a", "b"]), { teamA: ["a", "b"], teamB: [] }, none, rng)).toBeNull();
    expect(pickForCourt(small, new Set(), null, none, rng)).toBeNull();
  });

  it("reserved players who are not waiting any more are ignored", () => {
    const p2 = pool.map((x) => (x.playerId === "g" || x.playerId === "h" ? { ...x, status: "left" as const } : x));
    const s = pickForCourt(p2, new Set(["e", "f"]), { teamA: ["g", "h"], teamB: ["e", "f"] }, none, rng)!;
    expect(s.teamB).toEqual(["e", "f"]);
    expect(s.teamA.sort()).toEqual(["a", "b"]);
  });
});

describe("confirm text: who comes in next", () => {
  const sp = (id: string, nickname: string): SessionPlayerView => ({ id: `sp-${id}`, playerId: id, nickname, pictureUrl: null, level: "ไก่โอ๊ค", points: 2, status: "waiting", gamesPlayed: 0, arrived: true, helper: false, lineLinked: false, queuedAt: "2026-11-04T10:00:00Z", queuedTeam: null });
  const players = [sp("a", "เมย์"), sp("b", "แบงค์"), sp("c", "ปุ้ย"), sp("d", "โอ๊ต")];
  const court: CourtView = { courtNo: 3, label: 3, match: null };
  const team = (over: Partial<QueueTeamView>): QueueTeamView => ({ id: "t1", no: 1, teamA: [players[0], players[1]], teamB: [players[2]], busy: [], ready: true, ...over });

  it("names the first ready waiting team", () => {
    expect(nextUpText(court, [team({})], ["x"], players)).toBe("ทีมถัดไป #1: เมย์ · แบงค์ · ปุ้ย (ขาด 1 คน ระบบเติมจากคิว)");
  });
  it("a team only waiting for people on this court counts too", () => {
    expect(nextUpText(court, [team({ ready: false, busy: [{ playerId: "a", courtNo: 3 }] })], [], players)).toContain("ทีมถัดไป #1");
    expect(nextUpText(court, [team({ ready: false, busy: [{ playerId: "a", courtNo: 1 }] })], ["a", "b", "c", "d"], players)).toBe("คู่ถัดไป: เมย์ · แบงค์ · ปุ้ย · โอ๊ต");
  });
  it("compares the booked court number, not the slot", () => {
    const c5: CourtView = { courtNo: 1, label: 5, match: null };
    expect(nextUpText(c5, [team({ ready: false, busy: [{ playerId: "a", courtNo: 5 }] })], [], players)).toContain("ทีมถัดไป #1");
  });
  it("otherwise names the next auto pick", () => {
    expect(nextUpText(court, [], ["a", "b", "c", "d"], players)).toBe("คู่ถัดไป: เมย์ · แบงค์ · ปุ้ย · โอ๊ต");
  });
});
