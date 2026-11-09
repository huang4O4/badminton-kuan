import { describe, expect, it } from "vitest";
import { buildHistory, type QueuePlayer } from "../src/lib/pairing";
import { NEW_PLAYER_STATUS, notReadyLabel, ownStatusChange } from "../src/lib/ready";
import { pickNext, type QueueTeam } from "../src/lib/team-queue";
import type { Level } from "../src/lib/levels";

const q = (id: string, level: Level, status: QueuePlayer["status"] = "waiting", queuedAt = 0): QueuePlayer => ({ playerId: id, level, status, gamesPlayed: 0, queuedAt });
const ids = (s: { teamA: string[]; teamB: string[] }) => [...s.teamA, ...s.teamB].sort();

describe("พร้อม / ไม่พร้อม", () => {
  it("a newly added player starts ไม่พร้อม (resting)", () => {
    expect(NEW_PLAYER_STATUS).toBe("resting");
  });

  it("labels: never played = ยังไม่มา, played = พัก", () => {
    expect(notReadyLabel(0)).toBe("ยังไม่มา");
    expect(notReadyLabel(2)).toBe("😴 พัก");
  });

  it("a player can set their own status", () => {
    expect(ownStatusChange("me", { playerId: "me", status: "resting" }, true)).toEqual({ ok: true, change: true });
    expect(ownStatusChange("me", { playerId: "me", status: "waiting" }, false)).toEqual({ ok: true, change: true });
  });

  it("tapping the state you are already in changes nothing (keeps your queue place)", () => {
    expect(ownStatusChange("me", { playerId: "me", status: "waiting" }, true)).toEqual({ ok: true, change: false });
  });

  it("cannot set someone else's status", () => {
    expect(ownStatusChange("me", { playerId: "other", status: "resting" }, true)).toMatchObject({ ok: false, status: 403 });
  });

  it("not logged in / not registered, or not in this session", () => {
    expect(ownStatusChange(null, { playerId: "me", status: "resting" }, true)).toMatchObject({ ok: false, status: 401 });
    expect(ownStatusChange("me", undefined, true)).toMatchObject({ ok: false, status: 400 });
    expect(ownStatusChange("me", { playerId: "me", status: "left" }, true)).toMatchObject({ ok: false, status: 400 });
  });

  it("locked while playing", () => {
    expect(ownStatusChange("me", { playerId: "me", status: "playing" }, false)).toMatchObject({ ok: false, status: 400 });
  });
});

describe("ไม่พร้อม players are never put on court", () => {
  const none = buildHistory([]);
  const rng = () => 0.5;

  it("the free queue skips resting players", () => {
    const players = [q("a", "N", "resting"), q("b", "N"), q("c", "S"), q("d", "BG"), q("e", "P"), q("f", "N", "resting")];
    const n = pickNext(players, [], none, rng)!;
    expect(ids(n.split)).toEqual(["b", "c", "d", "e"]);
  });

  it("fewer than 4 ready: nobody goes on court", () => {
    const players = [q("a", "N", "resting"), q("b", "N"), q("c", "S"), q("d", "BG")];
    expect(pickNext(players, [], none, rng)).toBeNull();
  });

  it("a waiting-team member who goes ไม่พร้อม is taken out and the gap is filled from the queue", () => {
    // setResting drops the member from their team (dropReservation): the team keeps its other 3
    const team: QueueTeam = { id: "t1", teamA: ["a", "b"], teamB: ["c", "d"] };
    const afterDrop: QueueTeam = { ...team, teamA: ["b"] };
    const players = [q("a", "N", "resting"), q("b", "N"), q("c", "S"), q("d", "BG"), q("x", "N", "waiting", 5), q("y", "P", "resting", 1)];
    const n = pickNext(players, [afterDrop], none, rng)!;
    expect(n.teamId).toBe("t1");
    expect(ids(n.split)).toEqual(["b", "c", "d", "x"]); // refilled with the ready x, not the resting a or y
  });
});
