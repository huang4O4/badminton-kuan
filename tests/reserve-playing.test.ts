import { describe, expect, it } from "vitest";
import { buildHistory, nextAutoFour, pickForCourt, type QueuePlayer } from "../src/lib/pairing";
import { busyHint, busyInMatch, canReserve, eligibleForCourt, reservableGroups, type LiveRow } from "../src/lib/reservations";
import type { Level } from "../src/lib/levels";

const q = (id: string, level: Level, status: QueuePlayer["status"] = "waiting", queuedAt = 0): QueuePlayer => ({ playerId: id, level, status, gamesPlayed: 0, queuedAt });
const none = buildHistory([]);
const rng = () => 0.5;

// court 2: x, y, z, w playing (started). court 3: k, l, m, n รอเริ่ม.
const live: LiveRow[] = [
  { id: "m2", court_no: 2, started: true, match_players: ["x", "y", "z", "w"].map((player_id) => ({ player_id })) },
  { id: "m3", court_no: 3, started: false, match_players: ["k", "l", "m", "n"].map((player_id) => ({ player_id })) },
];

describe("waiting team (ทีมรอ) with players still on court", () => {
  it("a player in a started game can be reserved; one already in a รอเริ่ม match cannot", () => {
    expect(canReserve({ playerId: "a", status: "waiting" }, live)).toBe(true);
    expect(canReserve({ playerId: "x", status: "playing" }, live)).toBe(true);
    expect(canReserve({ playerId: "k", status: "playing" }, live)).toBe(false);
    expect(canReserve({ playerId: "r", status: "resting" }, live)).toBe(false);
  });

  it("the picker lists the queue, then each started court, and leaves out people reserved elsewhere", () => {
    const sp = (id: string, status: string, reservedCourt: number | null = null) => ({ playerId: id, status, reservedCourt });
    const queue = [sp("a", "waiting"), sp("b", "waiting", 4), sp("c", "waiting", 1)];
    const courts = [
      { courtNo: 2, match: { started: true, teamA: [sp("x", "playing"), sp("y", "playing", 4)], teamB: [sp("z", "playing"), sp("w", "playing")] } },
      { courtNo: 3, match: { started: false, teamA: [sp("k", "playing")], teamB: [] } },
      { courtNo: 1, match: null },
    ];
    const g = reservableGroups(queue, courts, 1);
    expect(g.map((x) => x.label)).toEqual(["รอคิว", "กำลังเล่นคอร์ท 2"]);
    expect(g[0].players.map((p) => p.playerId)).toEqual(["a", "c"]);
    expect(g[1].players.map((p) => p.playerId)).toEqual(["x", "z", "w"]);
  });

  it("when the court frees up, the reserved team goes on even though 2 are still playing on court 2", () => {
    const pool = [q("a", "P"), q("b", "N"), q("x", "S", "playing"), q("y", "BG", "playing"), q("e", "S"), q("f", "N")];
    const res = { teamA: ["a", "y"], teamB: ["b", "x"] };
    const split = pickForCourt(eligibleForCourt(pool, res, live), new Set(["a", "b", "x", "y"]), res, none, rng)!;
    expect(split.teamA).toEqual(["a", "y"]);
    expect(split.teamB).toEqual(["b", "x"]);
    const m1: LiveRow = { id: "m1", court_no: 1, started: false, match_players: ["a", "y", "b", "x"].map((player_id) => ({ player_id })) };
    expect(busyInMatch([...live, m1], "m1")).toEqual([
      { playerId: "y", courtNo: 2 },
      { playerId: "x", courtNo: 2 },
    ]);
    expect(busyHint(["ต้น", "ปุ้ย"])).toBe("รอ ต้น, ปุ้ย เล่นจบ หรือแตะชื่อเพื่อเปลี่ยน");
  });

  it("players still on court are only available to the court they are reserved for", () => {
    const pool = [q("a", "P"), q("b", "N"), q("c", "S"), q("x", "S", "playing"), q("d", "BG")];
    const other = pickForCourt(eligibleForCourt(pool, null, live), new Set(["x"]), null, none, rng)!;
    expect([...other.teamA, ...other.teamB].sort()).toEqual(["a", "b", "c", "d"]);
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
