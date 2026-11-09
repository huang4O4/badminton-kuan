import { describe, expect, it } from "vitest";
import { computeRanking, countsForRank } from "../src/lib/ranking";

const P = (id: string) => ({ playerId: id, nickname: id });
const players = ["a", "b", "c", "d"].map(P);
const games = [
  { endedAt: "2026-11-09T11:30:00Z", winner: "A" as const, teamA: ["a", "b"], teamB: ["c", "d"] },
  { endedAt: "2026-11-09T11:50:00Z", winner: "A" as const, teamA: ["a", "b"], teamB: ["c", "d"] },
  { endedAt: "2026-11-09T12:10:00Z", winner: "B" as const, teamA: ["a", "b"], teamB: ["c", "d"] },
];
const rankAfter = (resetAt: string | null) => computeRanking(players, games.filter((g) => countsForRank(g.endedAt, resetAt)));
const stats = (r: ReturnType<typeof rankAfter>, id: string) => {
  const x = [...r.ranked, ...r.unranked].find((y) => y.player.playerId === id)!;
  return [x.wins, x.losses, x.matches];
};

describe("รีเซ็ตแรงค์ก๊วนนี้", () => {
  it("never reset: every game counts", () => {
    expect(stats(rankAfter(null), "a")).toEqual([2, 1, 3]);
  });

  it("ignores games that ended before the reset", () => {
    const r = rankAfter("2026-11-09T12:00:00Z"); // 19:00 Bangkok
    expect(stats(r, "a")).toEqual([0, 1, 1]);
    expect(stats(r, "c")).toEqual([1, 0, 1]);
    expect(r.ranked).toEqual([]);
  });

  it("reset with no later games: everyone back to 0", () => {
    const r = rankAfter("2026-11-09T13:00:00Z");
    for (const id of ["a", "b", "c", "d"]) expect(stats(r, id)).toEqual([0, 0, 0]);
  });

  it("a game ending exactly at the reset, or without an end time, does not count", () => {
    expect(countsForRank("2026-11-09T12:00:00Z", "2026-11-09T12:00:00Z")).toBe(false);
    expect(countsForRank(null, "2026-11-09T12:00:00Z")).toBe(false);
    expect(countsForRank("2026-11-09T12:00:00.001Z", "2026-11-09T12:00:00Z")).toBe(true);
  });
});
