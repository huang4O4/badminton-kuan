import { describe, expect, it } from "vitest";
import { computeRanking, MIN_GAMES, pct, type ResultMatch } from "../src/lib/ranking";

const P = (id: string) => ({ playerId: id, nickname: id });
const players = ["a", "b", "c", "d", "e"].map(P);
const m = (winner: ResultMatch["winner"], teamA: string[], teamB: string[]): ResultMatch => ({ winner, teamA, teamB });

describe("per-session ranking", () => {
  it("counts wins and losses only for games with a winner", () => {
    const { ranked, unranked } = computeRanking(players, [m("A", ["a", "b"], ["c", "d"]), m(null, ["a", "b"], ["c", "d"])]);
    expect(ranked).toEqual([]);
    const a = unranked.find((r) => r.player.playerId === "a")!;
    expect([a.wins, a.losses, a.matches]).toEqual([1, 0, 1]);
    expect(unranked.find((r) => r.player.playerId === "c")!.losses).toBe(1);
  });

  it(`needs ${MIN_GAMES} games; sorts by wins then win rate; min games`, () => {
    const games = [
      m("A", ["a", "b"], ["c", "d"]),
      m("A", ["a", "c"], ["b", "d"]),
      m("B", ["d", "b"], ["a", "c"]), // a: 3W, b: 1W2L, c: 2W1L, d: 3L
      m("A", ["a", "e"], ["c", "d"]), // a: 4W, c: 2W2L, d: 4L, e: 1W
    ];
    const { ranked, unranked } = computeRanking(players, games);
    expect(ranked.map((r) => [r.player.playerId, r.rank])).toEqual([
      ["a", 1],
      ["c", 2],
      ["b", 3],
      ["d", 4],
    ]);
    expect(unranked.map((r) => r.player.playerId)).toEqual(["e"]);
    expect(pct(ranked[0])).toBe("100%");
  });

  it("win rate breaks a tie in wins", () => {
    const games = [m("A", ["a", "x"], ["b", "y"]), m("A", ["a", "x"], ["b", "y"]), m("B", ["a", "x"], ["b", "y"]), m("A", ["b", "y"], ["c", "z"]), m("A", ["b", "y"], ["c", "z"]), m("B", ["b", "y"], ["c", "z"]), m("B", ["b", "y"], ["c", "z"])];
    const { ranked } = computeRanking([P("a"), P("b")], games);
    // a: 2W1L (67%), b: 3W4L -> b has more wins
    expect(ranked.map((r) => r.player.playerId)).toEqual(["b", "a"]);
    const { ranked: r2 } = computeRanking([P("a"), P("x"), P("b")], games.slice(0, 3));
    expect(r2.map((r) => [r.player.playerId, r.rank])).toEqual([["a", 1], ["x", 1], ["b", 3]]); // equal wins + rate share a rank
    expect(pct({ winRate: 0, matches: 0 })).toBe("–");
  });
});
