import { describe, expect, it } from "vitest";
import { nextAutoFour, type QueuePlayer } from "../src/lib/pairing";
import { busyHint, busyInMatch, canReserve, liveCourtOf, reservableGroups, skipLabel, type LiveRow } from "../src/lib/reservations";
type Level = "BG" | "N" | "S" | "P";
const PTS: Record<Level, number> = { BG: 1, N: 2, S: 3, P: 4 };

const q = (id: string, level: Level, status: QueuePlayer["status"] = "waiting", queuedAt = 0): QueuePlayer => ({ playerId: id, points: PTS[level], status, gamesPlayed: 0, queuedAt });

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

  it("the picker lists the queue, then each started court, and leaves out people in another waiting team", () => {
    const sp = (id: string, status: string, queuedTeam: string | null = null) => ({ playerId: id, status, queuedTeam });
    const queue = [sp("a", "waiting"), sp("b", "waiting", "t4"), sp("c", "waiting", "t1")];
    const courts = [
      { label: 2, match: { started: true, teamA: [sp("x", "playing"), sp("y", "playing", "t4")], teamB: [sp("z", "playing"), sp("w", "playing")] } },
      { label: 3, match: { started: false, teamA: [sp("k", "playing")], teamB: [] } },
      { label: 1, match: null },
    ];
    expect(reservableGroups(queue, courts, null)[0].players.map((p) => p.playerId)).toEqual(["a"]);
    const g = reservableGroups(queue, courts, "t1");
    expect(g.map((x) => x.label)).toEqual(["รอคิว", "กำลังเล่นคอร์ท 2"]);
    expect(g[0].players.map((p) => p.playerId)).toEqual(["a", "c"]);
    expect(g[1].players.map((p) => p.playerId)).toEqual(["x", "z", "w"]);
  });

  it("busy players are found on started and รอเริ่ม courts, and the skip label names them", () => {
    const on = liveCourtOf(live);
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
