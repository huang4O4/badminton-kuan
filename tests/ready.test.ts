import { describe, expect, it } from "vitest";
import { buildHistory, type QueuePlayer } from "../src/lib/pairing";
import { HOME_LABEL, NEW_PLAYER_STATUS, notReadyLabel, ownHomeChange, ownStatusChange, restPlan, type LiveGame } from "../src/lib/ready";
import { pickNext, type QueueTeam } from "../src/lib/team-queue";
type Level = "BG" | "N" | "S" | "P";
const PTS: Record<Level, number> = { BG: 1, N: 2, S: 3, P: 4 };

const q = (id: string, level: Level, status: QueuePlayer["status"] = "waiting", queuedAt = 0): QueuePlayer => ({ playerId: id, points: PTS[level], status, gamesPlayed: 0, queuedAt });
const ids = (s: { teamA: string[]; teamB: string[] }) => [...s.teamA, ...s.teamB].sort();

describe("พร้อม / ไม่พร้อม", () => {
  it("a newly added player starts ไม่พร้อม (resting)", () => {
    expect(NEW_PLAYER_STATUS).toBe("resting");
  });

  it("labels: not arrived since the ก๊วน opened = ยังไม่มา, arrived then ไม่พร้อม = พัก, left = กลับบ้าน", () => {
    expect(notReadyLabel(false)).toBe("ยังไม่มา");
    expect(notReadyLabel(true)).toBe("😴 พัก");
    expect(HOME_LABEL).toBe("🏠 กลับบ้าน");
  });

  it("ไม่ไหวเลี้ยว: only your own entry, once arrived, not during a started game; already home = no change", () => {
    const me = (status: "waiting" | "resting" | "playing" | "left", arrived = true) => ({ playerId: "me", status, arrived });
    expect(ownHomeChange("me", me("waiting"), false)).toEqual({ ok: true, change: true });
    expect(ownHomeChange("me", me("resting"), false)).toEqual({ ok: true, change: true });
    expect(ownHomeChange("me", me("playing"), false)).toEqual({ ok: true, change: true }); // on a รอเริ่ม court
    expect(ownHomeChange("me", me("playing"), true)).toMatchObject({ ok: false, status: 400 });
    expect(ownHomeChange("me", me("resting", false), false)).toMatchObject({ ok: false, status: 400 });
    expect(ownHomeChange("me", me("left"), false)).toEqual({ ok: true, change: false });
    expect(ownHomeChange("me", { ...me("waiting"), playerId: "other" }, false)).toMatchObject({ ok: false, status: 403 });
    expect(ownHomeChange("me", undefined, false)).toMatchObject({ ok: false, status: 400 });
    expect(ownHomeChange(null, me("waiting"), false)).toMatchObject({ ok: false, status: 401 });
  });

  it("a player can set their own status", () => {
    expect(ownStatusChange("me", { playerId: "me", status: "resting" }, true, false)).toEqual({ ok: true, change: true });
    expect(ownStatusChange("me", { playerId: "me", status: "waiting" }, false, false)).toEqual({ ok: true, change: true });
  });

  it("tapping the state you are already in changes nothing (keeps your queue place)", () => {
    expect(ownStatusChange("me", { playerId: "me", status: "waiting" }, true, false)).toEqual({ ok: true, change: false });
  });

  it("cannot set someone else's status", () => {
    expect(ownStatusChange("me", { playerId: "other", status: "resting" }, true, false)).toMatchObject({ ok: false, status: 403 });
  });

  it("not logged in / not registered, or not in this session", () => {
    expect(ownStatusChange(null, { playerId: "me", status: "resting" }, true, false)).toMatchObject({ ok: false, status: 401 });
    expect(ownStatusChange("me", { playerId: "me", status: "left" }, true, false)).toMatchObject({ ok: false, status: 403 });
  });

  it("locked once the game has started", () => {
    expect(ownStatusChange("me", { playerId: "me", status: "playing" }, false, true)).toMatchObject({ ok: false, status: 400 });
  });

  it("on a รอเริ่ม court the player can still go ไม่พร้อม", () => {
    expect(ownStatusChange("me", { playerId: "me", status: "playing" }, false, false)).toEqual({ ok: true, change: true });
    expect(ownStatusChange("me", { playerId: "me", status: "playing" }, true, false)).toEqual({ ok: true, change: false });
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

describe("ไม่พร้อม while on a court that is รอเริ่ม", () => {
  const pending: LiveGame = { id: "m1", courtNo: 2, started: false, playerIds: ["me", "b", "c", "d"] };
  const started: LiveGame = { id: "m2", courtNo: 1, started: true, playerIds: ["s1", "s2", "s3", "s4"] };
  const base = [q("me", "N", "playing"), q("b", "N", "playing"), q("c", "S", "playing"), q("d", "BG", "playing"), q("s1", "N", "playing"), q("s2", "N", "playing"), q("s3", "N", "playing"), q("s4", "N", "playing")];

  it("is swapped out for the next free ready player (fewest games, then longest wait)", () => {
    const players = [...base, { ...q("x", "N", "waiting", 5), gamesPlayed: 2 }, q("y", "P", "waiting", 9), q("z", "S", "waiting", 1), q("r", "N", "resting", 0)];
    // z and y have 0 games; z waited longer. z is lined up in a waiting team, so y goes in.
    expect(restPlan("me", [pending, started], players, new Set(["z"]))).toEqual({ kind: "swap", matchId: "m1", inPlayerId: "y" });
  });

  it("nobody free and ready: the pending game is cancelled (court filled again from the queue)", () => {
    const players = [...base, q("r", "N", "resting"), q("t", "S", "waiting")];
    expect(restPlan("me", [pending, started], players, new Set(["t"]))).toEqual({ kind: "cancel", matchId: "m1", courtNo: 2 });
  });

  it("still refused once their game has started", () => {
    expect(restPlan("s1", [pending, started], [...base, q("y", "P")], new Set())).toEqual({ kind: "reject" });
  });

  it("refused if also in a started game elsewhere (lined up on a รอเริ่ม court while still playing)", () => {
    const both: LiveGame = { ...pending, playerIds: ["s1", "b", "c", "d"] };
    expect(restPlan("s1", [both, started], [...base, q("y", "P")], new Set())).toEqual({ kind: "reject" });
  });

  it("not on any court: just rests", () => {
    expect(restPlan("y", [pending, started], [...base, q("y", "P")], new Set())).toEqual({ kind: "rest" });
  });
});
