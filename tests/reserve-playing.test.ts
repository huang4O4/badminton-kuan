import { describe, expect, it } from "vitest";
import { nextAutoFour, type QueuePlayer } from "../src/lib/pairing";
import { busyCourtOf, busyHint, busyInMatch, canReserve, reservableGroups, skipLabel, type LiveRow } from "../src/lib/reservations";
type Level = "BG" | "N" | "S" | "P";
const PTS: Record<Level, number> = { BG: 1, N: 2, S: 3, P: 4 };

const q = (id: string, level: Level, status: QueuePlayer["status"] = "waiting", queuedAt = 0): QueuePlayer => ({ playerId: id, points: PTS[level], status, gamesPlayed: 0, queuedAt });

// court 2: x, y, z, w playing (started). court 3: k, l, m, n รอเริ่ม.
const live: LiveRow[] = [
  { id: "m2", court_no: 2, started: true, match_players: ["x", "y", "z", "w"].map((player_id) => ({ player_id })) },
  { id: "m3", court_no: 3, started: false, match_players: ["k", "l", "m", "n"].map((player_id) => ({ player_id })) },
];

describe("waiting team (ทีมรอ) with players still on court", () => {
  it("anyone waiting or on a court (started or รอเริ่ม) can be put in a waiting team", () => {
    expect(canReserve({ status: "waiting" })).toBe(true);
    expect(canReserve({ status: "playing" })).toBe(true);
    expect(canReserve({ status: "resting" })).toBe(false);
    expect(canReserve({ status: "left" })).toBe(false);
  });
  it("the picker lists the queue, started courts, then รอเริ่ม courts; people already in teams included, each once", () => {
    const sp = (id: string, status: string) => ({ playerId: id, status });
    const queue = [sp("a", "waiting"), sp("b", "waiting")];
    const courts = [
      { label: 2, match: { started: true, teamA: [sp("x", "playing"), sp("y", "playing")], teamB: [sp("z", "playing"), sp("w", "playing")] } },
      { label: 3, match: { started: false, teamA: [sp("k", "playing"), sp("x", "playing")], teamB: [sp("l", "playing")] } },
      { label: 1, match: null },
    ];
    const g = reservableGroups(queue, courts);
    expect(g.map((x) => x.label)).toEqual(["รอคิว", "กำลังเล่นคอร์ท 2", "รอเริ่มคอร์ท 3"]);
    expect(g[0].players.map((p) => p.playerId)).toEqual(["a", "b"]);
    expect(g[1].players.map((p) => p.playerId)).toEqual(["x", "y", "z", "w"]);
    expect(g[2].players.map((p) => p.playerId)).toEqual(["k", "l"]);
  });
  it("a player on a started court and a รอเริ่ม court is freed by the รอเริ่ม court", () => {
    const both: LiveRow[] = [...live, { id: "m4", court_no: 4, started: false, match_players: [{ player_id: "x" }] }];
    const c = busyCourtOf(both);
    expect(c.get("x")).toBe(4);
    expect(c.get("y")).toBe(2);
    expect(c.get("k")).toBe(3);
  });

  it("the picker keeps the รอคิว group first even when the queue is empty, and drops a court whose people all appeared earlier", () => {
    const sp = (id: string, status: string) => ({ playerId: id, status });
    const courts = [
      { label: 2, match: { started: true, teamA: [sp("x", "playing"), sp("y", "playing")], teamB: [sp("z", "playing"), sp("w", "playing")] } },
      { label: 3, match: { started: false, teamA: [sp("x", "playing"), sp("y", "playing")], teamB: [sp("z", "playing"), sp("w", "playing")] } },
    ];
    const g = reservableGroups([], courts);
    expect(g.map((x) => x.label)).toEqual(["รอคิว", "กำลังเล่นคอร์ท 2"]);
    expect(g[0].players).toEqual([]);
  });

  it("busy players are found on started and รอเริ่ม courts, and the skip label names them", () => {
    const on = busyCourtOf(live);
    expect(on.get("x")).toBe(2);
    expect(on.get("k")).toBe(3);
    expect(skipLabel([{ name: "บอล", courtNo: 1 }])).toBe("รอ บอล (คอร์ท 1)");
    expect(skipLabel([{ name: "บอล", courtNo: 2 }, { name: "ต้า", courtNo: 1 }])).toBe("รอ บอล, ต้า (คอร์ท 1, 2)");
    expect(busyHint(["ต้น", "ปุ้ย"])).toBe("รอ ต้น, ปุ้ย เล่นจบ หรือแตะชื่อเพื่อเปลี่ยน");
  });

  it("once their game ends, a reserved player is back in the queue but never auto-picked for another court", () => {
    const pool = [q("x", "S", "waiting", 0), q("a", "P", "waiting", 1), q("b", "N", "waiting", 2), q("c", "S", "waiting", 3), q("d", "BG", "waiting", 4)];
    expect(nextAutoFour(pool, new Set(["x"]))!.map((p) => p.playerId)).toEqual(["a", "b", "c", "d"]);
  });

  it("a busy match is not started and the start check sees the busy players", () => {
    const m1: LiveRow = { id: "m1", court_no: 1, started: false, match_players: ["a", "b", "c", "d"].map((player_id) => ({ player_id })) };
    expect(busyInMatch([...live, m1], "m1")).toEqual([]);
    expect(busyInMatch(live, "m2")).toEqual([]); // started games are never "busy"
  });
});
