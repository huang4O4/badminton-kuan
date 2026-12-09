/**
 * LINE turn notifications (src/lib/line-notify.ts) against the shared in-memory Supabase stand-in. The two RPCs
 * mirror the SQL in 20261208000018 (reserve_line_push via grantSlots, sync_line_usage via max(sent, floor)).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bangkokMonth, grantSlots } from "../src/lib/line-rules";
import { createFakeDb, type Row } from "./support/fake-db";

const { pending } = vi.hoisted(() => ({ pending: [] as (() => unknown)[] }));

const monthRow = (month: string): Row => {
  const all = fake.rows("line_push_month");
  let r = all.find((x) => x.month === month);
  if (!r) {
    r = { month, sent: 0, line_used: null, checked_at: null, exhausted: false };
    all.push(r);
  }
  return r;
};

const fake = createFakeDb({
  rpc: {
    reserve_line_push: (a: { p_month: string; p_n: number; p_limit: number }) => {
      if (a.p_n <= 0 || a.p_limit <= 0) return 0;
      const r = monthRow(a.p_month);
      const g = grantSlots({ sent: r.sent, exhausted: r.exhausted }, a.p_n, a.p_limit);
      r.sent += g;
      return g;
    },
    sync_line_usage: (a: { p_month: string; p_floor: number | null; p_line_used: number | null }) => {
      const r = monthRow(a.p_month);
      r.sent = Math.max(r.sent, a.p_floor ?? 0);
      r.line_used = a.p_line_used ?? r.line_used;
      r.checked_at = new Date().toISOString();
      return null;
    },
  },
});
const rows = fake.rows;
const rpcCalls = fake.rpcCalls;

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn((fn: () => unknown) => void pending.push(fn)) }));
vi.mock("../src/lib/db", () => ({ db: () => fake.client, audit: vi.fn() }));

const { after } = await import("next/server");
const { notifyPlacement, notifyLater, lineAdminInfo, syncFriendOnLogin, setFriend } = await import("../src/lib/line-notify");

type Route = { status: number; body: unknown };
let routes: Record<string, Route> = {};
const routed = async (url: string): Promise<Response> => {
  const path = new URL(url).pathname;
  const r = routes[path] ?? (path.startsWith("/v2/bot/profile/") ? { status: 404, body: { message: "Not found" } } : undefined);
  if (!r) throw new Error(`no route for ${url}`);
  return new Response(JSON.stringify(r.body), { status: r.status });
};
const fetchMock = vi.fn<(url: string, init?: unknown) => Promise<Response>>(routed);
type Push = { to: string; messages: { type: string; text: string }[] };
const pushCallsList = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/v2/bot/message/push"));
const pushes = (): Push[] => pushCallsList().map(([, init]) => JSON.parse((init as { body: string }).body));
const pushCalls = () => pushCallsList().length;
const profileCalls = () => fetchMock.mock.calls.map(([u]) => new URL(String(u)).pathname).filter((p) => p.startsWith("/v2/bot/profile/"));

const player = (n: number, name: string): Row => ({ id: `p${n}`, nickname: name, line_user_id: `U${n}`, line_friend: true });
const ALL = ["p1", "p2", "p3", "p4"];

function seed() {
  fake.reset({
    sessions: [{ id: "s1", line_notify: true, share_code: "abcdefghjk", status: "live" }],
    players: [player(1, "A"), player(2, "B"), player(3, "C"), player(4, "D"), player(5, "E"), player(6, "F"), player(7, "G"), player(8, "H")],
    matches: [{ id: "m1", session_id: "s1", court_no: 5, status: "playing", started: false }],
    match_players: [
      { match_id: "m1", player_id: "p1", team: "A" },
      { match_id: "m1", player_id: "p2", team: "A" },
      { match_id: "m1", player_id: "p3", team: "B" },
      { match_id: "m1", player_id: "p4", team: "B" },
    ],
  });
}

/** A second live match m2 on `court` with `ids` (team A = first two). */
function addM2(court: number, started: boolean, ids: string[]) {
  rows("matches").push({ id: "m2", session_id: "s1", court_no: court, status: "playing", started });
  ids.forEach((id, i) => rows("match_players").push({ match_id: "m2", player_id: id, team: i < 2 ? "A" : "B" }));
}
const P = (id: string) => rows("players").find((p) => p.id === id)!;

beforeEach(() => {
  vi.clearAllMocks();
  pending.length = 0;
  seed();
  process.env.NEXT_PUBLIC_SITE_URL = "https://kuan.test";
  process.env.LINE_MESSAGING_TOKEN = "tok";
  process.env.LINE_MESSAGING_SECRET = "sec";
  process.env.LINE_OA_ID = "@603hlyhr";
  delete process.env.LINE_MONTHLY_LIMIT;
  routes = {
    "/v2/bot/message/push": { status: 200, body: {} },
    "/v2/bot/message/quota": { status: 200, body: { type: "limited", value: 300 } },
    "/v2/bot/message/quota/consumption": { status: 200, body: { totalUsage: 0 } },
    "/friendship/v1/status": { status: 200, body: { friendFlag: true } },
  };
  fetchMock.mockReset();
  fetchMock.mockImplementation(routed);
  vi.stubGlobal("fetch", fetchMock);
});

describe("notifyPlacement", () => {
  it("sends one message to each of the 4 in team order", async () => {
    await notifyPlacement("s1", "m1", ALL);
    expect(pushes().map((p) => p.to)).toEqual(["U1", "U2", "U3", "U4"]);
    expect(pushes()[0].messages).toEqual([
      { type: "text", text: "🏸 ถึงคิวคุณแล้ว! ไปคอร์ท 5\n\n🤝 คู่ของคุณ\n• B\n\n🆚 ฝั่งตรงข้าม\n• C\n• D\n\nดูคิว: https://kuan.test/s/abcdefghjk" },
    ]);
    expect(rows("line_push_month")[0]).toMatchObject({ month: bangkokMonth(new Date()), sent: 4 });
    expect(rows("line_notified")).toHaveLength(4);
  });

  it("toggle off -> nothing sent, nothing reserved, no dedupe rows", async () => {
    rows("sessions")[0].line_notify = false;
    await notifyPlacement("s1", "m1", ALL);
    expect(pushes()).toEqual([]);
    expect(rows("line_notified")).toEqual([]);
    expect(rows("line_push_month")).toEqual([]);
  });

  it("only LINE friends with a LINE id", async () => {
    P("p2").line_friend = false;
    P("p4").line_user_id = null;
    await notifyPlacement("s1", "m1", ALL);
    expect(pushes().map((p) => p.to)).toEqual(["U1", "U3"]);
    expect(rpcCalls("reserve_line_push")[0].p_n).toBe(2);
  });

  it("a second notifyPlacement for the same match sends nothing", async () => {
    await notifyPlacement("s1", "m1", ALL);
    await notifyPlacement("s1", "m1", ALL);
    expect(pushes()).toHaveLength(4);
    expect(rpcCalls("reserve_line_push")).toHaveLength(1);
  });

  it("a player no longer in the match is skipped", async () => {
    await notifyPlacement("s1", "m1", ["p1", "p5"]);
    expect(pushes().map((p) => p.to)).toEqual(["U1"]);
  });

  it("quota partly left: only the first N in team order", async () => {
    rows("line_push_month").push({ month: bangkokMonth(new Date()), sent: 288, line_used: null, checked_at: new Date().toISOString(), exhausted: false });
    await notifyPlacement("s1", "m1", ALL);
    expect(pushes().map((p) => p.to)).toEqual(["U1", "U2"]);
    expect(rows("line_push_month")[0].sent).toBe(290);
  });

  it("LINE reports less left: adopts LINE's number", async () => {
    rows("line_push_month").push({ month: bangkokMonth(new Date()), sent: 10, line_used: null, checked_at: null, exhausted: false });
    routes["/v2/bot/message/quota/consumption"] = { status: 200, body: { totalUsage: 298 } };
    await notifyPlacement("s1", "m1", ALL);
    expect(pushes()).toHaveLength(2);
    expect(rows("line_push_month")[0]).toMatchObject({ line_used: 298, sent: 290 });
  });

  it("monthly-limit error marks the month exhausted and stops", async () => {
    routes["/v2/bot/message/push"] = { status: 429, body: { message: "You have reached your monthly limit." } };
    await notifyPlacement("s1", "m1", ALL);
    expect(pushCalls()).toBe(1);
    expect(rows("line_push_month")[0].exhausted).toBe(true);
    addM2(3, false, ["p5", "p6", "p7", "p8"]);
    await notifyPlacement("s1", "m2", ["p5", "p6", "p7", "p8"]);
    expect(pushCalls()).toBe(1);
  });

  it("a failed push is logged and the rest still go out", async () => {
    let n = 0;
    fetchMock.mockImplementation(async (url: string) => {
      const path = new URL(url).pathname;
      if (path === "/v2/bot/message/push" && n++ === 0) return new Response(JSON.stringify({ message: "bad" }), { status: 400 });
      return routed(url);
    });
    await notifyPlacement("s1", "m1", ALL);
    expect(pushCalls()).toBe(4);
    expect(rows("line_push_month")[0].sent).toBe(4);
  });

  it("รอเริ่ม with someone still on another court adds the wait line (not for themselves)", async () => {
    addM2(3, true, ["p5", "p6", "p7", "p4"]);
    await notifyPlacement("s1", "m1", ALL);
    expect(pushes()).toHaveLength(4);
    expect(pushes()[0].messages[0].text).toContain("\n⏳ รอ D เล่นจบก่อนเริ่ม\n");
    expect(pushes()[3].messages[0].text).not.toContain("รอ ");
  });

  it("match gone before after() ran -> nothing sent", async () => {
    rows("matches")[0].status = "cancelled";
    await notifyPlacement("s1", "m1", ALL);
    expect(pushes()).toEqual([]);
  });

  it("LINE not configured -> nothing read or sent", async () => {
    delete process.env.LINE_MESSAGING_TOKEN;
    await notifyPlacement("s1", "m1", ALL);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rows("line_notified")).toEqual([]);
  });

  it("LINE down: never throws", async () => {
    fetchMock.mockRejectedValue(new Error("down"));
    await expect(notifyPlacement("s1", "m1", ALL)).resolves.toBeUndefined();
  });

  it("DB error: never throws", async () => {
    fake.failTable = "sessions";
    await expect(notifyPlacement("s1", "m1", ALL)).resolves.toBeUndefined();
    expect(pushes()).toEqual([]);
  });

  it("dedupe table error: never throws, nothing sent", async () => {
    fake.failTable = "line_notified";
    await expect(notifyPlacement("s1", "m1", ALL)).resolves.toBeUndefined();
    expect(pushes()).toEqual([]);
    expect(rpcCalls("reserve_line_push")).toHaveLength(0);
  });

  it("quota read failing twice -> endpoint fetched once within 5 minutes", async () => {
    routes["/v2/bot/message/quota"] = { status: 500, body: {} };
    routes["/v2/bot/message/quota/consumption"] = { status: 500, body: {} };
    addM2(3, false, ["p5", "p6", "p7", "p8"]);
    await notifyPlacement("s1", "m1", ALL);
    await notifyPlacement("s1", "m2", ["p5", "p6", "p7", "p8"]);
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/v2/bot/message/quota"))).toHaveLength(2);
    expect(rpcCalls("sync_line_usage")).toHaveLength(1);
    expect(rpcCalls("sync_line_usage")[0]).toMatchObject({ p_floor: null, p_line_used: null });
    expect(rows("line_push_month")[0].checked_at).not.toBeNull();
    expect(pushes()).toHaveLength(8);
  });
});

describe("friend recheck at placement", () => {
  it("a non-friend with a LINE id who is an OA friend gets line_friend=true and the push", async () => {
    P("p2").line_friend = false;
    rows("players").push({ id: "p9", nickname: "B2", line_user_id: "U2", line_friend: false });
    routes["/v2/bot/profile/U2"] = { status: 200, body: { userId: "U2" } };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await notifyPlacement("s1", "m1", ALL);
    expect(profileCalls()).toEqual(["/v2/bot/profile/U2"]);
    expect(P("p2").line_friend).toBe(true);
    expect(P("p9").line_friend).toBe(true);
    expect(pushes().map((p) => p.to)).toEqual(["U1", "U2", "U3", "U4"]);
    expect(log.mock.calls.map((c) => String(c[0]))).toContain("[line] friend recheck: checked 1, now friends 1");
    log.mockRestore();
  });

  it("recheck says not a friend (404) or unknown (500 / network) -> no push, no update", async () => {
    for (const id of ["p2", "p3", "p4"]) P(id).line_friend = false;
    routes["/v2/bot/profile/U3"] = { status: 500, body: {} };
    fetchMock.mockImplementation(async (url: string) => {
      if (new URL(url).pathname === "/v2/bot/profile/U4") throw new TypeError("down");
      return routed(url);
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await notifyPlacement("s1", "m1", ALL);
    err.mockRestore();
    expect(profileCalls().sort()).toEqual(["/v2/bot/profile/U2", "/v2/bot/profile/U3", "/v2/bot/profile/U4"]);
    expect(["p2", "p3", "p4"].map((id) => P(id).line_friend)).toEqual([false, false, false]);
    expect(pushes().map((p) => p.to)).toEqual(["U1"]);
  });

  it("null never writes false over an existing value", async () => {
    P("p2").line_friend = null as unknown as boolean;
    routes["/v2/bot/profile/U2"] = { status: 500, body: {} };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await notifyPlacement("s1", "m1", ALL);
    err.mockRestore();
    expect(P("p2").line_friend).toBeNull();
  });

  it("all non-friends and none confirmed -> skip line counts the post-recheck state", async () => {
    for (const id of ALL) P(id).line_friend = false;
    routes["/v2/bot/profile/U1"] = { status: 200, body: {} };
    fake.failIf = (table, eqs) => table === "players" && "line_user_id" in eqs;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await notifyPlacement("s1", "m1", ALL);
    // the DB write failed, but U1 is still sent for this placement
    expect(P("p1").line_friend).toBe(false);
    expect(pushes().map((p) => p.to)).toEqual(["U1"]);
    expect(err.mock.calls.map((c) => String(c[0]))).toContain("[line] friend recheck store LineDbError friend recheck players");
    log.mockClear();
    fake.failIf = null;
    routes["/v2/bot/profile/U1"] = { status: 404, body: {} };
    P("p1").line_friend = false;
    addM2(3, false, ["p1", "p2", "p3", "p4"]);
    rows("matches")[0].status = "done";
    await notifyPlacement("s1", "m2", ALL);
    expect(log.mock.calls.map((c) => String(c[0]))).toContain(
      "[line] skip: no OA friends in match m2 (players 4, with LINE 4, friends 0)",
    );
    log.mockRestore();
    err.mockRestore();
  });

  it("players already friends are not rechecked; players without a LINE id are not checked", async () => {
    P("p3").line_user_id = null;
    P("p3").line_friend = false;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await notifyPlacement("s1", "m1", ALL);
    expect(profileCalls()).toEqual([]);
    expect(log.mock.calls.map((c) => String(c[0])).some((l) => l.includes("friend recheck"))).toBe(false);
    expect(pushes().map((p) => p.to)).toEqual(["U1", "U2", "U4"]);
    log.mockRestore();
  });
});

describe("notifyLater", () => {
  it("schedules notifyPlacement with after()", async () => {
    notifyLater("s1", "m1", ALL);
    expect(after).toHaveBeenCalledTimes(1);
    expect(pending).toHaveLength(1);
    await pending[0]();
    expect(pushes()).toHaveLength(4);
  });
  it("notifyLater does not call after when LINE is not configured", () => {
    delete process.env.LINE_MESSAGING_TOKEN;
    notifyLater("s1", "m1", ["p1"]);
    expect(after).not.toHaveBeenCalled();
  });
  it("notifyLater swallows an after() that throws", () => {
    vi.mocked(after).mockImplementationOnce(() => {
      throw new Error("outside request scope");
    });
    expect(() => notifyLater("s1", "m1", ["p1"])).not.toThrow();
  });
});

describe("lineAdminInfo", () => {
  it("lineAdminInfo returns null for a normal organizer", async () => {
    expect(await lineAdminInfo({ role: "organizer" }, "s1")).toBeNull();
  });
  it("lineAdminInfo returns null when LINE is not configured", async () => {
    delete process.env.LINE_OA_ID;
    expect(await lineAdminInfo({ role: "super_admin" }, "s1")).toBeNull();
  });
  it("lineAdminInfo counts usage and friends (left excluded)", async () => {
    for (const id of ["p1", "p2", "p3", "p4"]) rows("session_players").push({ session_id: "s1", player_id: id, status: "waiting" });
    rows("session_players").push({ session_id: "s1", player_id: "p5", status: "left" });
    P("p3").line_friend = false;
    rows("line_push_month").push({ month: bangkokMonth(new Date()), sent: 120, line_used: null, checked_at: null, exhausted: false });
    expect(await lineAdminInfo({ role: "super_admin" }, "s1")).toEqual({ sent: 120, limit: 290, exhausted: false, friends: 3, players: 4 });
  });
  it("lineAdminInfo: no month row yet -> 0 sent", async () => {
    expect(await lineAdminInfo({ role: "super_admin" }, "s1")).toEqual({ sent: 0, limit: 290, exhausted: false, friends: 0, players: 0 });
  });
  it("lineAdminInfo: DB error -> null", async () => {
    fake.failTable = "session_players";
    await expect(lineAdminInfo({ role: "super_admin" }, "s1")).resolves.toBeNull();
  });
});

describe("friend flag", () => {
  function seedU1(flag: boolean) {
    fake.reset({
      players: [
        { id: "a1", nickname: "x", line_user_id: "U1", line_friend: flag },
        { id: "a2", nickname: "y", line_user_id: "U1", line_friend: flag },
        { id: "a3", nickname: "z", line_user_id: "U9", line_friend: false },
      ],
    });
  }
  const u1 = () => rows("players").filter((p) => p.line_user_id === "U1");

  it("syncFriendOnLogin stores friendFlag on every row with that LINE id and returns it", async () => {
    seedU1(false);
    expect(await syncFriendOnLogin("at", "U1")).toBe(true);
    expect(u1().every((p) => p.line_friend === true)).toBe(true);
    expect(rows("players").find((p) => p.line_user_id === "U9")!.line_friend).toBe(false);
  });
  it("syncFriendOnLogin: LINE 401 -> rows unchanged and returns null", async () => {
    seedU1(true);
    routes["/friendship/v1/status"] = { status: 401, body: { message: "invalid token" } };
    expect(await syncFriendOnLogin("bad", "U1")).toBeNull();
    expect(u1().every((p) => p.line_friend === true)).toBe(true);
  });
  it("syncFriendOnLogin: undefined token -> fetch not called and returns null", async () => {
    seedU1(false);
    expect(await syncFriendOnLogin(undefined, "U1")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("syncFriendOnLogin: LINE not configured -> fetch not called and returns null", async () => {
    seedU1(false);
    delete process.env.LINE_MESSAGING_SECRET;
    expect(await syncFriendOnLogin("at", "U1")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("syncFriendOnLogin: DB error -> returns null, no throw", async () => {
    seedU1(false);
    fake.failTable = "players";
    await expect(syncFriendOnLogin("at", "U1")).resolves.toBeNull();
  });
  it("setFriend updates every row with that LINE id (webhook follow / unfollow)", async () => {
    seedU1(false);
    await setFriend("U1", true);
    expect(u1().every((p) => p.line_friend === true)).toBe(true);
    expect(rows("players").find((p) => p.line_user_id === "U9")!.line_friend).toBe(false);
    await setFriend("U1", false);
    expect(u1().every((p) => p.line_friend === false)).toBe(true);
  });
  it("setFriend throws on a DB error", async () => {
    seedU1(false);
    fake.failTable = "players";
    await expect(setFriend("U1", true)).rejects.toThrow();
  });
});
