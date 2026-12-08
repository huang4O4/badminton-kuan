import { describe, expect, it } from "vitest";
import { rankEntryFor } from "../src/lib/rank-entry";
import type { RankEntry, SessionPlayerView } from "../src/lib/types";

const entry = (playerId: string, rank: number | null, matches: number): RankEntry => ({ playerId, nickname: playerId, pictureUrl: null, level: null, wins: 1, losses: matches - 1, matches, winRate: 1 / matches, rank });
const player = (playerId: string) => ({ playerId, nickname: `n-${playerId}`, pictureUrl: "pic", level: "B" }) as unknown as SessionPlayerView;

describe("rankEntryFor", () => {
  const st = { rank: { ranked: [entry("a", 1, 3)], unranked: [entry("b", null, 1)] }, players: [player("a"), player("b"), player("c")] };

  it("returns the ranked entry", () => expect(rankEntryFor(st, "a")).toBe(st.rank.ranked[0]));
  it("returns the unranked entry", () => expect(rankEntryFor(st, "b")).toBe(st.rank.unranked[0]));
  it("builds a zero-stat entry for a player with no counted games", () => {
    expect(rankEntryFor(st, "c")).toEqual({ playerId: "c", nickname: "n-c", pictureUrl: "pic", level: "B", wins: 0, losses: 0, matches: 0, winRate: 0, rank: null });
  });
  it("uses the given player view when not in the player list", () => {
    expect(rankEntryFor(st, "d", player("d"))?.nickname).toBe("n-d");
  });
  it("returns null for an unknown player", () => expect(rankEntryFor(st, "z")).toBeNull());
});
