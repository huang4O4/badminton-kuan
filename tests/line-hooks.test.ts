/**
 * LINE turn-notification hooks in the engine: who gets scheduled (notifyLater is mocked here), the line_notify flag
 * (setLineNotify / endSession / buildState) and the line_friend flag on new players rows (registerPlayer / addSelf).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, type Row } from "./support/fake-db";

let seq = 0;
let refuseClaims = false;
let configured = true;

const fake = createFakeDb({
  rpc: {
    // mirrors claim_queue_team: refuses when the session is not live, the court is not listed or already has a game
    claim_queue_team: (a: Row) => {
      if (refuseClaims) return null;
      const s = fake.rows("sessions").find((x) => x.id === a.p_session)!;
      if (s.status !== "live" || !(s.court_numbers as number[]).includes(a.p_court)) return null;
      if (fake.rows("matches").some((m) => m.session_id === s.id && m.status === "playing" && m.court_no === a.p_court)) return null;
      const id = `m${++seq}`;
      fake.rows("matches").push({ id, session_id: s.id, court_no: a.p_court, status: "playing", started: a.p_started, started_at: "t" });
      for (const [team, ids] of [["A", a.p_team_a], ["B", a.p_team_b]] as const)
        for (const pid of ids as string[]) {
          fake.rows("match_players").push({ match_id: id, player_id: pid, team });
          fake.rows("session_players").find((x) => x.player_id === pid)!.status = "playing";
        }
      return id;
    },
  },
});
const rows = fake.rows;

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("../src/lib/db", () => ({ db: () => fake.client, audit: vi.fn() }));
vi.mock("../src/lib/line-push", () => ({ addFriendUrl: () => "https://line.me/R/ti/p/%40603hlyhr", lineConfigured: () => configured }));
vi.mock("../src/lib/line-notify", () => ({ notifyLater: vi.fn(), lineAdminInfo: vi.fn(async () => null) }));

const { notifyLater } = await import("../src/lib/line-notify");
const { HttpError } = await import("../src/lib/auth");
const { addSelf, buildState, endSession, fillCourts, registerPlayer, setLineNotify, swapPlayer, viewerFor } = await import("../src/lib/engine");

const CODE = "abcdefghjk";
const LEVEL = "A";
const M1 = "11111111-1111-4111-8111-111111111111";
const OUT = "11111111-1111-4111-8111-111111111112";
const IN = "11111111-1111-4111-8111-111111111113";

const session = () => rows("sessions")[0];
const state = () => buildState(session());

function baseSession(numbers: number[]): Row {
  return {
    id: "s1", organizer_id: "o1", name: "ก๊วน", share_code: CODE, status: "live", auto_start: false, line_notify: false,
    courts: numbers.length, court_numbers: numbers, total_price: 0, levels: ["A", "B"], rank_reset_at: null,
  };
}

let n = 0;
function player(status: string, id = `p${++n}`) {
  rows("players").push({ id, organizer_id: "o1", nickname: id });
  rows("session_players").push({ id: `sp-${id}`, session_id: "s1", player_id: id, status, games_played: 0, queued_at: `2026-01-01T00:00:${String(++n).padStart(2, "0")}Z`, level: LEVEL });
  return id;
}

/** A started game on each listed court (4 players each), plus `waiting` free players. */
function setup(numbers: number[], gamesOn: number[], waiting = 0) {
  fake.reset({ sessions: [baseSession(numbers)] });
  n = 0;
  for (const c of gamesOn) {
    const id = `g${c}`;
    rows("matches").push({ id, session_id: "s1", court_no: c, status: "playing", started: true, started_at: "t" });
    for (const team of ["A", "A", "B", "B"]) rows("match_players").push({ match_id: id, player_id: player("playing"), team });
  }
  for (let i = 0; i < waiting; i++) player("waiting");
}

/** Court 5 holds M1 with OUT + 3 others; IN is waiting (or already in M1 on team B with `inOnCourt`). */
function setupSwap(started: boolean, inOnCourt = false) {
  fake.reset({ sessions: [baseSession([5])] });
  n = 0;
  rows("matches").push({ id: M1, session_id: "s1", court_no: 5, status: "playing", started, started_at: "t" });
  const a2 = "11111111-1111-4111-8111-111111111114";
  const b1 = "11111111-1111-4111-8111-111111111115";
  const b2 = "11111111-1111-4111-8111-111111111116";
  for (const [pid, team] of [[OUT, "A"], [a2, "A"], [b1, "B"], [inOnCourt ? IN : b2, "B"]] as const) {
    player("playing", pid);
    rows("match_players").push({ match_id: M1, player_id: pid, team });
  }
  if (!inOnCourt) player("waiting", IN);
}

beforeEach(() => {
  vi.clearAllMocks();
  refuseClaims = false;
  configured = true;
  seq = 0;
});

describe("placement hooks", () => {
  it("fillCourts notifies the 4 of each claimed match", async () => {
    setup([5, 6], [], 8);
    const filled = await fillCourts("s1");
    expect(filled).toEqual([5, 6]);
    expect(notifyLater).toHaveBeenCalledTimes(2);
    for (const [sid, mid, ids] of vi.mocked(notifyLater).mock.calls) {
      expect(sid).toBe("s1");
      const mps = rows("match_players").filter((x) => x.match_id === mid);
      expect([...ids].sort()).toEqual(mps.map((x) => x.player_id).sort());
      // team A first, then team B
      expect(ids).toEqual([...mps.filter((x) => x.team === "A"), ...mps.filter((x) => x.team === "B")].map((x) => x.player_id));
    }
  });

  it("a refused claim notifies nobody", async () => {
    setup([5], [], 4);
    refuseClaims = true;
    expect(await fillCourts("s1")).toEqual([]);
    expect(notifyLater).not.toHaveBeenCalled();
  });

  it("swap into a รอเริ่ม game notifies only the incoming player", async () => {
    setupSwap(false);
    await swapPlayer("s1", M1, OUT, IN);
    expect(rows("match_players").some((x) => x.match_id === M1 && x.player_id === IN)).toBe(true);
    expect(notifyLater).toHaveBeenCalledWith("s1", M1, [IN]);
    expect(notifyLater).toHaveBeenCalledTimes(1);
  });

  it("swap into a started game notifies nobody", async () => {
    setupSwap(true);
    await swapPlayer("s1", M1, OUT, IN);
    expect(rows("match_players").some((x) => x.match_id === M1 && x.player_id === IN)).toBe(true);
    expect(notifyLater).not.toHaveBeenCalled();
  });

  it("team switch on the same court notifies nobody", async () => {
    setupSwap(false, true);
    await swapPlayer("s1", M1, OUT, IN);
    expect(rows("match_players").find((x) => x.player_id === IN)!.team).toBe("A");
    expect(notifyLater).not.toHaveBeenCalled();
  });
});

describe("line_notify flag", () => {
  it("endSession turns line_notify off", async () => {
    setup([5], []);
    session().line_notify = true;
    await endSession("s1");
    expect(session().status).toBe("ended");
    expect(session().line_notify).toBe(false);
  });

  it("setLineNotify only flips the flag", async () => {
    setup([5], [], 4);
    await setLineNotify("s1", true);
    expect(session().line_notify).toBe(true);
    expect(rows("matches")).toHaveLength(0);
    expect(notifyLater).not.toHaveBeenCalled();
  });

  it("setLineNotify ON for an ended session -> 400 and the flag stays false", async () => {
    setup([5], []);
    session().status = "ended";
    const err = await setLineNotify("s1", true).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(400);
    expect(session().line_notify).toBe(false);
  });

  it("setLineNotify OFF for an ended session is a no-op, not an error", async () => {
    setup([5], []);
    session().status = "ended";
    await setLineNotify("s1", false);
    expect(session().line_notify).toBe(false);
  });

  it("buildState exposes line_notify", async () => {
    setup([5], []);
    session().line_notify = true;
    expect((await state()).session.line_notify).toBe(true);
    session().line_notify = false;
    expect((await state()).session.line_notify).toBe(false);
  });
});

describe("line_friend on new players rows", () => {
  const org = { id: "o1", line_user_id: "U1", display_name: "Org", picture_url: null, role: "organizer" as const, status: "active" as const };

  it("registerPlayer after a friend login -> new row line_friend true", async () => {
    setup([5], []);
    await registerPlayer(CODE, { lineId: "U1", name: "a", picture: null, friend: true }, { nickname: "A", level: LEVEL });
    expect(rows("players").find((p) => p.line_user_id === "U1")!.line_friend).toBe(true);
  });

  it("registerPlayer without the claim and no friend row -> line_friend false", async () => {
    setup([5], []);
    await registerPlayer(CODE, { lineId: "U1", name: "a", picture: null }, { nickname: "A", level: LEVEL });
    expect(rows("players").find((p) => p.line_user_id === "U1")!.line_friend).toBe(false);
  });

  it("registerPlayer with friend:false and no friend row -> line_friend false", async () => {
    setup([5], []);
    await registerPlayer(CODE, { lineId: "U1", name: "a", picture: null, friend: false }, { nickname: "A", level: LEVEL });
    expect(rows("players").find((p) => p.line_user_id === "U1")!.line_friend).toBe(false);
  });

  it("registerPlayer inherits line_friend from another organizer's row with the same LINE id", async () => {
    setup([5], []);
    rows("players").push({ id: "x1", organizer_id: "o2", nickname: "B", line_user_id: "U1", line_friend: true });
    await registerPlayer(CODE, { lineId: "U1", name: "a", picture: null }, { nickname: "A", level: LEVEL });
    expect(rows("players").find((p) => p.organizer_id === "o1" && p.line_user_id === "U1")!.line_friend).toBe(true);
  });

  it("registerPlayer does not inherit from a non-friend row of another LINE id", async () => {
    setup([5], []);
    rows("players").push({ id: "x1", organizer_id: "o2", nickname: "B", line_user_id: "U2", line_friend: true });
    rows("players").push({ id: "x2", organizer_id: "o3", nickname: "C", line_user_id: "U1", line_friend: false });
    await registerPlayer(CODE, { lineId: "U1", name: "a", picture: null }, { nickname: "A", level: LEVEL });
    expect(rows("players").find((p) => p.organizer_id === "o1" && p.line_user_id === "U1")!.line_friend).toBe(false);
  });

  it("addSelf inherits line_friend from an existing row with the user's LINE id", async () => {
    setup([5], []);
    rows("players").push({ id: "x1", organizer_id: "o2", nickname: "B", line_user_id: "U1", line_friend: true });
    await addSelf(org, "s1", { nickname: "Org", level: LEVEL });
    const newRow = rows("players").find((p) => p.organizer_id === "o1" && p.line_user_id === "U1")!;
    expect(newRow.line_friend).toBe(true);
  });

  it("addSelf with no friend row -> line_friend false", async () => {
    setup([5], []);
    await addSelf(org, "s1", { nickname: "Org", level: LEVEL });
    expect(rows("players").find((p) => p.organizer_id === "o1" && p.line_user_id === "U1")!.line_friend).toBe(false);
  });

  it("registerPlayer still succeeds when the friend-inherit query errors (logged with [line])", async () => {
    setup([5], []);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fake.failIf = (t, eqs) => t === "players" && eqs.line_friend === true;
    await registerPlayer(CODE, { lineId: "U1", name: "a", picture: null }, { nickname: "A", level: LEVEL });
    const row = rows("players").find((p) => p.line_user_id === "U1")!;
    expect(row.line_friend).toBe(false);
    expect(rows("session_players").some((x) => x.player_id === row.id)).toBe(true);
    expect(log.mock.calls.some(([m]) => String(m).startsWith("[line] friend inherit failed"))).toBe(true);
    log.mockRestore();
  });

  it("addSelf still succeeds when the friend-inherit query errors", async () => {
    setup([5], []);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fake.failIf = (t, eqs) => t === "players" && eqs.line_friend === true;
    const id = await addSelf(org, "s1", { nickname: "Org", level: LEVEL });
    expect(rows("players").find((p) => p.id === id)!.line_friend).toBe(false);
    log.mockRestore();
  });

  it("LINE unconfigured -> no friend-inherit query, line_friend false", async () => {
    setup([5], []);
    configured = false;
    rows("players").push({ id: "x1", organizer_id: "o2", nickname: "B", line_user_id: "U1", line_friend: true });
    const inheritQueries: Row[] = [];
    fake.failIf = (t, eqs) => {
      if (t === "players" && "line_friend" in eqs) inheritQueries.push(eqs);
      return false;
    };
    await registerPlayer(CODE, { lineId: "U1", name: "a", picture: null }, { nickname: "A", level: LEVEL });
    expect(inheritQueries).toHaveLength(0);
    expect(rows("players").find((p) => p.organizer_id === "o1" && p.line_user_id === "U1")!.line_friend).toBe(false);
  });

  it("a webhook follow (setFriend) still flips an existing row later", async () => {
    setup([5], []);
    await registerPlayer(CODE, { lineId: "U1", name: "a", picture: null }, { nickname: "A", level: LEVEL });
    const row = rows("players").find((p) => p.line_user_id === "U1")!;
    expect(row.line_friend).toBe(false);
    const real = await vi.importActual<typeof import("../src/lib/line-notify")>("../src/lib/line-notify");
    await real.setFriend("U1", true);
    expect(row.line_friend).toBe(true);
  });

  it("viewerFor carries the add-friend link and the player's friend flag", async () => {
    fake.reset({ sessions: [baseSession([1])] });
    rows("players").push({ id: "P1", organizer_id: "o1", nickname: "a", line_user_id: "U1", line_friend: false });
    const v = await viewerFor(CODE, { lineId: "U1", name: "a", picture: null }, null);
    expect(v.addFriendUrl).toBe("https://line.me/R/ti/p/%40603hlyhr");
    expect(v.player).toMatchObject({ playerId: "P1", lineFriend: false });
  });
});
