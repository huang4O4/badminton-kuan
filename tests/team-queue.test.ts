import { describe, expect, it } from "vitest";
import { buildHistory, type QueuePlayer } from "../src/lib/pairing";
import { moveTeam, pickNext, queuedIds, teamIsReady, withoutClaimed, type QueueTeam } from "../src/lib/team-queue";
type Level = "BG" | "N" | "S" | "P";
const PTS: Record<Level, number> = { BG: 1, N: 2, S: 3, P: 4 };

const q = (id: string, level: Level, status: QueuePlayer["status"] = "waiting", queuedAt = 0): QueuePlayer => ({ playerId: id, points: PTS[level], status, gamesPlayed: 0, queuedAt });
const none = buildHistory([]);
const rng = () => 0.5;
const ids = (s: { teamA: string[]; teamB: string[] }) => [...s.teamA, ...s.teamB].sort();

// t1: บอล (b) still playing on a court; t2: all free; free queue: e f g h
const players = [q("b", "P", "playing"), q("m", "BG"), q("k", "S"), q("p", "N"), q("o", "P"), q("r", "N"), q("t", "S"), q("j", "BG"), q("e", "S", "waiting", 1), q("f", "N", "waiting", 2), q("g", "P", "waiting", 3), q("h", "BG", "waiting", 4)];
const t1: QueueTeam = { id: "t1", teamA: ["b", "m"], teamB: ["k", "p"] };
const t2: QueueTeam = { id: "t2", teamA: ["o", "r"], teamB: ["t", "j"] };

describe("shared waiting-team queue", () => {
  it("a team is ready only when every member is free", () => {
    expect(teamIsReady(t1, players)).toBe(false);
    expect(teamIsReady(t2, players)).toBe(true);
  });

  it("a free court takes the first ready team, skipping one with a busy player (as arranged)", () => {
    const n = pickNext(players, [t1, t2], none, rng)!;
    expect(n.teamId).toBe("t2");
    expect(n.split.teamA).toEqual(["o", "r"]);
    expect(n.split.teamB).toEqual(["t", "j"]);
  });

  it("the skipped team goes first once its player is free", () => {
    const freed = players.map((p) => (p.playerId === "b" ? { ...p, status: "waiting" as const } : p));
    expect(pickNext(freed, [t1, t2], none, rng)!.teamId).toBe("t1");
  });

  it("no ready team: the next 4 come from people not in any team", () => {
    const n = pickNext(players, [t1], none, rng)!;
    expect(n.teamId).toBeNull();
    expect(ids(n.split)).not.toContain("m");
    expect(ids(n.split).every((id) => !queuedIds([t1]).has(id))).toBe(true);
  });

  it("an incomplete ready team is topped up from the free queue, never from another team", () => {
    const short: QueueTeam = { id: "t3", teamA: ["o"], teamB: ["t", "j"] };
    const n = pickNext(players, [short, t1], none, rng)!;
    expect(n.teamId).toBe("t3");
    expect(ids(n.split)).toContain("o");
    const extra = ids(n.split).filter((id) => !["o", "t", "j"].includes(id));
    expect(extra).toHaveLength(1);
    expect(queuedIds([t1]).has(extra[0])).toBe(false);
  });

  it("returns null when nobody can go", () => {
    expect(pickNext([q("a", "P"), q("b", "N")], [], none, rng)).toBeNull();
  });

  it("▲▼ swaps a team with its neighbour", () => {
    expect(moveTeam(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveTeam(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveTeam(["a", "b"], "a", -1)).toBeNull();
    expect(moveTeam(["a", "b"], "b", 1)).toBeNull();
  });

  it("claiming a team leaves other teams that share a player intact", () => {
    const a: QueueTeam = { id: "a", teamA: ["o", "r"], teamB: ["t", "j"] };
    const c: QueueTeam = { id: "c", teamA: ["o", "e"], teamB: ["f", "g"] };
    expect(withoutClaimed([a, t1, c], "a")).toEqual([t1, c]);
    expect(withoutClaimed([a, c], null)).toEqual([a, c]);
  });
  it("a player in two ready teams goes on only one court; the other team waits", () => {
    const a: QueueTeam = { id: "a", teamA: ["o", "r"], teamB: ["t", "j"] };
    const c: QueueTeam = { id: "c", teamA: ["o", "e"], teamB: ["f", "g"] };
    const pool = players.map((p) => ({ ...p }));
    const first = pickNext(pool, [a, c], none, rng)!;
    expect(first.teamId).toBe("a");
    for (const id of [...first.split.teamA, ...first.split.teamB]) pool.find((p) => p.playerId === id)!.status = "playing";
    const rest = withoutClaimed([a, c], "a");
    expect(teamIsReady(rest[0], pool)).toBe(false);
    // c waits for o; the court goes to the 4 people in no team instead
    const next = pickNext(pool, rest, none, rng)!;
    expect(next.teamId).toBeNull();
    expect(ids(next.split)).not.toContain("o");
    expect(ids(next.split)).toEqual(["h", "k", "m", "p"]);
    // game over: o is free again, so the skipped team c goes on
    pool.find((p) => p.playerId === "o")!.status = "waiting";
    expect(pickNext(pool, rest, none, rng)!.teamId).toBe("c");
  });
});
