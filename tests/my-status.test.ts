import { describe, expect, it } from "vitest";
import { myCourtsFirst, myStatus } from "../src/lib/my-status";
import type { CourtView, QueueTeamView, SessionPlayerView, SPStatus } from "../src/lib/types";

const P = (id: string, status: SPStatus = "waiting", extra: Partial<SessionPlayerView> = {}): SessionPlayerView => ({
  id: `sp-${id}`, playerId: id, nickname: id, pictureUrl: null, level: null, points: null, status, gamesPlayed: 0,
  arrived: true, helper: false, lineLinked: false, queuedAt: "", queuedTeams: [], ...extra,
});
const court = (no: number, started: boolean, ids: string[], busy: QueueTeamView["busy"] = []): CourtView => ({
  courtNo: no, label: no,
  match: { id: `m${no}`, started, startedAt: "", busy, teamA: ids.slice(0, 2).map((i) => P(i, "playing")), teamB: ids.slice(2).map((i) => P(i, "playing")) },
});
const team = (no: number, ids: string[], ready = true, busy: QueueTeamView["busy"] = []): QueueTeamView => ({
  id: `t${no}`, no, ready, busy, teamA: ids.slice(0, 2).map((i) => P(i)), teamB: ids.slice(2).map((i) => P(i)),
});
const st = (o: Partial<Parameters<typeof myStatus>[0]>) => ({ players: [], courts: [], teams: [], queue: [], ...o });

describe("myStatus", () => {
  it("not in the ก๊วน / went home", () => {
    expect(myStatus(st({}), "me")).toEqual({ kind: "none" });
    expect(myStatus(st({ players: [P("me", "left")] }), "me")).toEqual({ kind: "home" });
  });

  it("on a court, not started → court (started false) with who it waits for", () => {
    const s = st({ players: [P("me", "playing")], courts: [court(3, false, ["a", "me", "b", "c"], [{ playerId: "a", courtNo: 5 }])] });
    expect(myStatus(s, "me")).toEqual({ kind: "court", courtNo: 3, label: 3, started: false, waitingFor: [{ playerId: "a", courtNo: 5 }] });
  });

  it("playing → court (started true)", () => {
    const s = st({ players: [P("me", "playing")], courts: [court(1, false, ["x", "y", "z", "w"]), court(2, true, ["me", "a", "b", "c"])] });
    expect(myStatus(s, "me")).toMatchObject({ kind: "court", label: 2, started: true, waitingFor: [] });
  });

  it("playing on 3 and already รอเริ่ม on 2 (courts listed 2 first) → court 3, started", () => {
    const s = st({ players: [P("me", "playing")], courts: [court(2, false, ["me", "a", "b", "c"], [{ playerId: "me", courtNo: 3 }]), court(3, true, ["me", "x", "y", "z"])] });
    expect(myStatus(s, "me")).toEqual({ kind: "court", courtNo: 3, label: 3, started: true, waitingFor: [] });
    expect(myCourtsFirst(s.courts, "me").map((c) => c.courtNo)).toEqual([3, 2]);
  });

  it("court beats a waiting team I am also lined up in", () => {
    const s = st({ players: [P("me", "playing")], courts: [court(2, true, ["me", "a", "b", "c"])], teams: [team(1, ["me", "d", "e", "f"], false)] });
    expect(myStatus(s, "me").kind).toBe("court");
  });

  it("ไม่พร้อม: พัก vs ยังไม่มา", () => {
    expect(myStatus(st({ players: [P("me", "resting")] }), "me")).toEqual({ kind: "resting", arrived: true });
    expect(myStatus(st({ players: [P("me", "resting", { arrived: false })] }), "me")).toEqual({ kind: "resting", arrived: false });
  });

  it("in several waiting teams → the lowest no", () => {
    const s = st({ players: [P("me")], teams: [team(2, ["a", "me", "b", "c"]), team(4, ["me", "x"]), team(3, ["d", "e", "f", "me"], false, [{ playerId: "d", courtNo: 1 }])] });
    expect(myStatus(s, "me")).toEqual({ kind: "team", no: 2, ready: true, waitingFor: [] });
  });

  it("team not ready → who it waits for", () => {
    const s = st({ players: [P("me")], teams: [team(1, ["me", "a", "b", "c"], false, [{ playerId: "a", courtNo: 4 }])] });
    expect(myStatus(s, "me")).toEqual({ kind: "team", no: 1, ready: false, waitingFor: [{ playerId: "a", courtNo: 4 }] });
  });

  it("player queue: numbered among players not in a waiting team", () => {
    const queue = [P("a", "waiting", { queuedTeams: ["t1"] }), P("b"), P("me")];
    expect(myStatus(st({ players: queue, queue }), "me")).toEqual({ kind: "queue", n: 2 });
  });

  it("ready but not in the queue list → waiting", () => {
    expect(myStatus(st({ players: [P("me")] }), "me")).toEqual({ kind: "waiting" });
  });
});
