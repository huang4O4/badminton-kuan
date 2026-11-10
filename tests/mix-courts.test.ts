import { describe, expect, it } from "vitest";
import { buildHistory, pickFromEveryone, type QueuePlayer } from "../src/lib/pairing";
import { pickNext } from "../src/lib/team-queue";

// 8 players, 2 courts. Court X (a,b vs c,d) just finished; court Y (e,f vs g,h) is still being played.
const free = (id: string, queuedAt: number, gamesPlayed = 1): QueuePlayer => ({ playerId: id, points: 2, status: "waiting", gamesPlayed, queuedAt });
const onY = (id: string): QueuePlayer => ({ playerId: id, points: 2, status: "playing", busy: true, gamesPlayed: 0, queuedAt: 0 });
const eight = () => [free("a", 100), free("b", 101), free("c", 102), free("d", 103), onY("e"), onY("f"), onY("g"), onY("h")];
// finished X plus the started game on Y
const hist = buildHistory([
  { teamA: ["a", "b"], teamB: ["c", "d"] },
  { teamA: ["e", "f"], teamB: ["g", "h"] },
]);
const ids = (s: { teamA: string[]; teamB: string[] } | null) => (s ? [...s.teamA, ...s.teamB].sort() : []);
const X = ["a", "b", "c", "d"];
const Y = ["e", "f", "g", "h"];

describe("next team from everyone (courts mix)", () => {
  it("one game ends: the next team mixes in players still on the other court instead of the same 4 again", () => {
    const s = pickFromEveryone(eight(), new Set(), hist);
    const four = ids(s);
    expect(four).not.toEqual(X);
    expect(four.filter((id) => X.includes(id)).length).toBe(2);
    expect(four.filter((id) => Y.includes(id)).length).toBe(2);
    expect(s!.partnerRepeats + s!.opponentRepeats).toBe(0);
    // the same through the court-fill entry point (no waiting teams)
    expect(ids(pickNext(eight(), [], hist)!.split)).toEqual(four);
  });

  it("a fully-free group is preferred when one is as good", () => {
    // i, j waited and have played less: they go first with two of the 4 who just finished, nobody busy
    const players = [...eight(), free("i", 0, 0), free("j", 1, 0)];
    const four = ids(pickFromEveryone(players, new Set(), hist));
    expect(four).toContain("i");
    expect(four).toContain("j");
    expect(four.some((id) => Y.includes(id))).toBe(false);
  });

  it("a ready waiting team still goes first; a team waiting on busy players keeps its place", () => {
    const teams = [
      { id: "t1", teamA: ["e", "a"], teamB: ["f", "b"] }, // e, f still on court Y
      { id: "t2", teamA: ["c", "i"], teamB: ["d", "j"] },
    ];
    const players = [...eight(), free("i", 0, 0), free("j", 1, 0)];
    expect(pickNext(players, teams, hist)!.teamId).toBe("t2");
  });

  it("never picks players already lined up on a รอเริ่ม court, resting players or players with no level", () => {
    const players = [
      ...eight().map((p) => (Y.includes(p.playerId) ? { ...p, busy: false } : p)), // Y players already on a รอเริ่ม court
      { ...free("r", 0, 0), status: "resting" as const },
      free("n", 0, 0),
    ];
    players[players.length - 1] = { ...players[players.length - 1], points: null };
    expect(ids(pickFromEveryone(players, new Set(), hist))).toEqual(X);
  });
});
