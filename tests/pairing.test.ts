import { describe, expect, it } from "vitest";
import {
  bestSplit,
  buildHistory,
  makeMatch,
  perPersonCost,
  rerollSplit,
  selectNextFour,
  sortQueue,
  type QueuePlayer,
} from "../src/lib/pairing";
type Level = "BG" | "N" | "S" | "P";
const PTS: Record<Level, number> = { BG: 1, N: 2, S: 3, P: 4 };

const p = (id: string, level: Level, gamesPlayed = 0, queuedAt = 0, status: QueuePlayer["status"] = "waiting"): QueuePlayer => ({
  playerId: id,
  points: PTS[level],
  gamesPlayed,
  queuedAt,
  status,
});
const noHistory = buildHistory([]);
const fixedRng = () => 0.5;
const team = (ids: string[]) => [...ids].sort().join(",");

describe("queue selection", () => {
  it("prioritises fewest games, then longest wait", () => {
    const players = [p("a", "P", 3, 1), p("b", "N", 1, 50), p("c", "S", 1, 10), p("d", "BG", 2, 0), p("e", "N", 0, 99), p("f", "S", 2, 5)];
    expect(sortQueue(players).map((x) => x.playerId)).toEqual(["e", "c", "b", "d", "f", "a"]);
    expect(selectNextFour(players)!.map((x) => x.playerId)).toEqual(["e", "c", "b", "d"]);
  });

  it("skips resting, playing and left players", () => {
    const players = [p("a", "P", 0, 0, "resting"), p("b", "N", 0, 0, "playing"), p("c", "S", 0, 0, "left"), p("d", "BG"), p("e", "N"), p("f", "S"), p("g", "P")];
    expect(selectNextFour(players)!.map((x) => x.playerId).sort()).toEqual(["d", "e", "f", "g"]);
  });

  it("returns null when fewer than 4 are waiting", () => {
    expect(selectNextFour([p("a", "P"), p("b", "N"), p("c", "S"), p("d", "S", 0, 0, "resting")])).toBeNull();
    expect(makeMatch([p("a", "P")], noHistory)).toBeNull();
  });
});

describe("team balancing", () => {
  it("never puts P+P vs BG+BG", () => {
    const s = bestSplit([p("p1", "P"), p("p2", "P"), p("b1", "BG"), p("b2", "BG")], noHistory, fixedRng);
    expect(s.diff).toBe(0);
    // each team has exactly one P
    for (const t of [s.teamA, s.teamB]) expect(t.filter((id) => id.startsWith("p"))).toHaveLength(1);
  });

  it("P+BG vs S+N (5 vs 5)", () => {
    const s = bestSplit([p("P", "P"), p("S", "S"), p("N", "N"), p("BG", "BG")], noHistory, fixedRng);
    expect(s.sumA).toBe(5);
    expect(s.sumB).toBe(5);
    expect([team(s.teamA), team(s.teamB)].sort()).toEqual(["BG,P", "N,S"]);
  });

  it("minimises difference when perfect balance is impossible", () => {
    // P,P,P,BG -> best is P+BG (5) vs P+P (8)? no: all splits are P+P vs P+BG => diff 3
    const s = bestSplit([p("a", "P"), p("b", "P"), p("c", "P"), p("d", "BG")], noHistory, fixedRng);
    expect(s.diff).toBe(3);
    // S,S,N,BG -> S+N(5) vs S+BG(4) diff 1 beats S+S(6) vs N+BG(3)
    const t = bestSplit([p("s1", "S"), p("s2", "S"), p("n", "N"), p("bg", "BG")], noHistory, fixedRng);
    expect(t.diff).toBe(1);
  });
});

describe("repeat avoidance", () => {
  it("among equally balanced splits, avoids previous partners", () => {
    // all N: every split has diff 0. a+b were partners before -> should not pair again
    const hist = buildHistory([{ teamA: ["a", "b"], teamB: ["x", "y"] }]);
    for (let i = 0; i < 20; i++) {
      const s = bestSplit([p("a", "N"), p("b", "N"), p("c", "N"), p("d", "N")], hist);
      expect(team(s.teamA)).not.toBe("a,b");
      expect(team(s.teamB)).not.toBe("a,b");
    }
  });

  it("then avoids previous opponents", () => {
    // a+b partnered, a+c partnered -> only a+d left; also check opponents weighting
    const hist = buildHistory([
      { teamA: ["a", "b"], teamB: ["c", "d"] },
      { teamA: ["a", "c"], teamB: ["b", "d"] },
    ]);
    const s = bestSplit([p("a", "N"), p("b", "N"), p("c", "N"), p("d", "N")], hist, fixedRng);
    expect([team(s.teamA), team(s.teamB)].sort()).toEqual(["a,d", "b,c"]);
  });

  it("balance still beats repeat avoidance (not strict)", () => {
    // P+BG vs S+N is the only diff-0 split, even though P and BG partnered before
    const hist = buildHistory([{ teamA: ["P", "BG"], teamB: ["S", "N"] }]);
    const s = bestSplit([p("P", "P"), p("S", "S"), p("N", "N"), p("BG", "BG")], hist, fixedRng);
    expect([team(s.teamA), team(s.teamB)].sort()).toEqual(["BG,P", "N,S"]);
  });
});

describe("re-roll", () => {
  it("returns a different split of the same 4 players", () => {
    const four = [p("a", "N"), p("b", "N"), p("c", "N"), p("d", "N")];
    const cur = { teamA: ["a", "b"], teamB: ["c", "d"] };
    const s = rerollSplit(four, cur, noHistory, fixedRng);
    expect([team(s.teamA), team(s.teamB)].sort()).not.toEqual(["a,b", "c,d"]);
    expect([...s.teamA, ...s.teamB].sort()).toEqual(["a", "b", "c", "d"]);
  });
});

describe("per-person cost", () => {
  it("splits equally, rounding up", () => {
    expect(perPersonCost(1600, 16)).toBe(100);
    expect(perPersonCost(1000, 3)).toBe(334);
    expect(perPersonCost(1000, 0)).toBe(0);
  });
});

describe("simulation", () => {
  it("games stay fair across many rounds on 3 courts", () => {
    const levels: Level[] = ["BG", "N", "N", "S", "S", "S", "P", "P", "N", "S", "BG", "P", "N", "S"];
    const players = levels.map((l, i) => p(`p${i}`, l, 0, i));
    const past: { teamA: string[]; teamB: string[] }[] = [];
    let clock = 100;
    for (let round = 0; round < 30; round++) {
      const s = makeMatch(players, buildHistory(past));
      expect(s).not.toBeNull();
      past.push({ teamA: s!.teamA, teamB: s!.teamB });
      for (const id of [...s!.teamA, ...s!.teamB]) {
        const pl = players.find((x) => x.playerId === id)!;
        pl.gamesPlayed++;
        pl.queuedAt = clock++;
      }
    }
    const games = players.map((x) => x.gamesPlayed);
    expect(Math.max(...games) - Math.min(...games)).toBeLessThanOrEqual(1);
  });
});
