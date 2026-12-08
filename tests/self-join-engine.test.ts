/**
 * Share-page self-join through the real engine functions, against a tiny in-memory stand-in for the Supabase client
 * (only the query shapes these paths use). auto_start is off, so no court filling runs.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
let seq = 0;

function query(table: string) {
  const rows = () => (tables[table] ??= []);
  const filters: ((r: Row) => boolean)[] = [];
  let op: { kind: "select" | "insert" | "upsert" | "update" | "delete"; data?: Row[]; patch?: Row; ignore?: boolean; keys?: string[] } = { kind: "select" };
  let embedPlayers = false;
  let one: "single" | "maybe" | null = null;
  const run = () => {
    let out: Row[];
    if (op.kind === "insert" || op.kind === "upsert") {
      out = [];
      for (const d of op.data!) {
        const dup = op.keys && rows().find((r) => op.keys!.every((k) => r[k] === d[k]));
        if (dup) {
          if (!op.ignore) return { data: null, error: { message: "duplicate key" } };
          continue;
        }
        const r = { id: `id${++seq}`, created_at: seq, ...d };
        rows().push(r);
        out.push(r);
      }
    } else {
      out = rows().filter((r) => filters.every((f) => f(r)));
      if (op.kind === "update") out.forEach((r) => Object.assign(r, op.patch));
      if (op.kind === "delete") tables[table] = rows().filter((r) => !out.includes(r));
    }
    if (embedPlayers) out = out.map((r) => ({ ...r, players: (tables.players ?? []).find((p) => p.id === r.player_id) ?? null }));
    if (one) return out.length ? { data: out[0], error: null } : one === "single" ? { data: null, error: { message: "no rows" } } : { data: null, error: null };
    return { data: out, error: null };
  };
  const q = {
    select(cols?: string) {
      if (cols?.includes("players(")) embedPlayers = true;
      return q;
    },
    insert(d: Row | Row[]) {
      op = { kind: "insert", data: [d].flat(), keys: table === "session_players" ? ["session_id", "player_id"] : undefined };
      return q;
    },
    upsert(d: Row[], o: { onConflict: string; ignoreDuplicates?: boolean }) {
      op = { kind: "upsert", data: d, keys: o.onConflict.split(","), ignore: o.ignoreDuplicates };
      return q;
    },
    update(patch: Row) {
      op = { kind: "update", patch };
      return q;
    },
    delete() {
      op = { kind: "delete" };
      return q;
    },
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
    in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
    order: () => q,
    limit: () => q,
    single: () => ((one = "single"), q),
    maybeSingle: () => ((one = "maybe"), q),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
  };
  return q;
}

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
let playerAccount: { lineId: string; name: string | null; picture: string | null } | null = null;
vi.mock("../src/lib/player-auth", () => ({ getPlayerAccount: async () => playerAccount }));
const rpcCalls: { name: string; args: Row }[] = [];
vi.mock("../src/lib/db", () => ({
  db: () => ({
    from: query,
    rpc: async (name: string, args: Row) => (rpcCalls.push({ name, args }), { data: name === "set_queue_team" ? "team-id" : null, error: null }),
  }),
  audit: vi.fn(),
}));

const { helperSession, runCourtAction, setHelper, setResting } = await import("../src/lib/engine");
const manageRoute = await import("../src/app/api/public/[code]/manage/route");
const { addSelf, addToSession, organizerSelf, registerPlayer, rejoin, reopenSession, setOwnHome, setOwnReady, startSession, viewerFor } = await import("../src/lib/engine");
const { FULL_ERROR, SELF_JOIN_CAP } = await import("../src/lib/join");

const CODE = "abcdefghjk";
const LEVELS = ["ลูกเจี๊ยบ", "ไก่โอ๊ค", "ไก่แจ้"];
const account = { lineId: "U1", name: "Tom", picture: null };
const sps = () => tables.session_players ?? [];

beforeEach(() => {
  rpcCalls.length = 0;
  for (const k of Object.keys(tables)) delete tables[k];
  tables.sessions = [{ id: "s1", organizer_id: "o1", share_code: CODE, status: "live", auto_start: false, levels: LEVELS }];
});

describe("ลงทะเบียน / พร้อม จากหน้าแชร์", () => {
  it("register: roster player + this session as ไม่พร้อม with the picked level", async () => {
    await registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่โอ๊ค" });
    expect(tables.players).toHaveLength(1);
    expect(sps()).toEqual([expect.objectContaining({ session_id: "s1", player_id: tables.players[0].id, status: "resting", level: "ไก่โอ๊ค" })]);
  });

  it("register again: no duplicate row, status kept", async () => {
    await registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่โอ๊ค" });
    sps()[0].status = "waiting";
    await registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่แจ้" });
    expect(sps()).toHaveLength(1);
    expect(sps()[0]).toMatchObject({ status: "waiting", level: "ไก่โอ๊ค" });
  });

  it("existing roster player not in this session: register sheet adds them to this session", async () => {
    tables.players = [{ id: "p1", organizer_id: "o1", nickname: "ทอม", line_user_id: "U1", level: "ไก่แจ้", level_session_id: "old" }];
    await registerPlayer(CODE, account, { nickname: "ทอม", level: "ลูกเจี๊ยบ" });
    expect(sps()).toEqual([expect.objectContaining({ player_id: "p1", status: "resting", level: "ลูกเจี๊ยบ" })]);
  });

  it("existing roster player not in this session pressing พร้อม joins as พร้อม (waiting), no level yet", async () => {
    tables.players = [{ id: "p1", organizer_id: "o1", nickname: "ทอม", line_user_id: "U1", level: "ไก่แจ้", level_session_id: "old" }];
    const viewer = await viewerFor(CODE, account, null);
    expect(viewer.player?.playerId).toBe("p1");
    await setOwnReady(CODE, viewer, true);
    expect(sps()).toEqual([expect.objectContaining({ session_id: "s1", player_id: "p1", status: "waiting", level: null })]);
  });

  it("removed by the organizer (left): cannot rejoin by พร้อม or by registering", async () => {
    tables.players = [{ id: "p1", organizer_id: "o1", nickname: "ทอม", line_user_id: "U1" }];
    tables.session_players = [{ id: "sp1", session_id: "s1", player_id: "p1", status: "left", level: null, games_played: 2, queued_at: "x", created_at: 0 }];
    const viewer = await viewerFor(CODE, account, null);
    await expect(setOwnReady(CODE, viewer, true)).rejects.toMatchObject({ status: 403 });
    await expect(registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่โอ๊ค" })).rejects.toMatchObject({ status: 403 });
    expect(sps()[0].status).toBe("left");
  });

  it("ended session: พร้อม is refused and registering adds to the roster only", async () => {
    tables.sessions[0].status = "ended";
    await registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่โอ๊ค" });
    expect(tables.players).toHaveLength(1);
    expect(sps()).toHaveLength(0);
    await expect(setOwnReady(CODE, await viewerFor(CODE, account, null), true)).rejects.toMatchObject({ status: 400 });
    expect(sps()).toHaveLength(0);
  });
});

describe("ก๊วนเต็ม: self-join stops at SELF_JOIN_CAP", () => {
  const fill = (n: number, status = "resting") => {
    tables.players = Array.from({ length: n }, (_, i) => ({ id: `f${i}`, organizer_id: "o1", nickname: `f${i}` }));
    tables.session_players = Array.from({ length: n }, (_, i) => ({ id: `fsp${i}`, session_id: "s1", player_id: `f${i}`, status, level: null, games_played: 0, queued_at: "x", created_at: i }));
  };

  it("full: registering is refused before any roster row is created", async () => {
    fill(SELF_JOIN_CAP);
    await expect(registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่โอ๊ค" })).rejects.toMatchObject({ status: 409, message: FULL_ERROR });
    expect(tables.players.some((p) => p.line_user_id === "U1")).toBe(false);
    expect(sps()).toHaveLength(SELF_JOIN_CAP);
  });

  it("full: an existing roster player pressing พร้อม is refused", async () => {
    fill(SELF_JOIN_CAP);
    tables.players.push({ id: "p1", organizer_id: "o1", nickname: "ทอม", line_user_id: "U1" });
    await expect(setOwnReady(CODE, await viewerFor(CODE, account, null), true)).rejects.toMatchObject({ status: 409, message: FULL_ERROR });
    await expect(registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่โอ๊ค" })).rejects.toMatchObject({ status: 409 });
    expect(sps()).toHaveLength(SELF_JOIN_CAP);
  });

  it("left players don't count toward the cap", async () => {
    fill(SELF_JOIN_CAP);
    sps()[0].status = "left";
    await registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่โอ๊ค" });
    expect(sps()).toHaveLength(SELF_JOIN_CAP + 1);
  });

  it("full: a player already in the ก๊วน can still switch พร้อม / ไม่พร้อม", async () => {
    fill(SELF_JOIN_CAP - 1);
    await registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่โอ๊ค" }); // the 200th
    const viewer = await viewerFor(CODE, account, null);
    await setOwnReady(CODE, viewer, true);
    expect(sps().find((r) => r.player_id === viewer.player!.playerId)?.status).toBe("waiting");
    await setOwnReady(CODE, viewer, false);
    expect(sps().find((r) => r.player_id === viewer.player!.playerId)?.status).toBe("resting");
  });

  it("organizer adding players is not capped", async () => {
    fill(SELF_JOIN_CAP);
    await addToSession({ id: "o1", role: "organizer" } as never, "s1", { nickname: "คนที่201", level: "ไก่แจ้" });
    expect(sps()).toHaveLength(SELF_JOIN_CAP + 1);
  });
});

describe("ผู้จัดลงเล่น (organizer adds themself, no player login)", () => {
  const org = { id: "o1", line_user_id: "UO", display_name: "Jingxuan", picture_url: "pic", role: "organizer" as const, status: "active" as const };
  const orgAccount = { lineId: "UO", name: "Jingxuan", picture: "pic" };

  it("creates a LINE-linked roster player and adds them ไม่พร้อม with the picked level; the share page recognises them", async () => {
    expect(await organizerSelf(org, tables.sessions[0])).toEqual({ name: "Jingxuan", picture: "pic", playerId: null });
    const id = await addSelf(org, "s1", { nickname: "Jingxuan", level: "ไก่แจ้" });
    expect(tables.players).toEqual([expect.objectContaining({ id, organizer_id: "o1", line_user_id: "UO", nickname: "Jingxuan", picture_url: "pic" })]);
    expect(sps()).toEqual([expect.objectContaining({ session_id: "s1", player_id: id, status: "resting", level: "ไก่แจ้" })]);
    expect((await viewerFor(CODE, orgAccount, null)).player).toMatchObject({ playerId: id, level: "ไก่แจ้" });
    expect((await organizerSelf(org, tables.sessions[0]))?.playerId).toBe(id);
  });

  it("reuses the LINE-linked roster row (e.g. registered via the share link before), renaming it if edited", async () => {
    tables.players = [{ id: "p9", organizer_id: "o1", nickname: "จิง", line_user_id: "UO" }];
    expect((await organizerSelf(org, tables.sessions[0]))?.name).toBe("จิง");
    expect(await addSelf(org, "s1", { nickname: "จิงจิง", level: "ลูกเจี๊ยบ" })).toBe("p9");
    expect(tables.players).toHaveLength(1);
    expect(tables.players[0].nickname).toBe("จิงจิง");
    expect(sps()).toEqual([expect.objectContaining({ player_id: "p9", status: "resting", level: "ลูกเจี๊ยบ" })]);
  });

  it("name taken by another (unlinked) roster row: ชื่อนี้มีแล้ว, nothing created or linked", async () => {
    tables.players = [{ id: "x1", organizer_id: "o1", nickname: "Jingxuan", line_user_id: null }];
    await expect(addSelf(org, "s1", { nickname: "Jingxuan", level: "ไก่แจ้" })).rejects.toMatchObject({ status: 400, message: "ชื่อนี้มีแล้ว" });
    expect(tables.players).toHaveLength(1);
    expect(tables.players[0].line_user_id).toBeNull();
    expect(sps()).toHaveLength(0);
  });

  it("already in this ก๊วน (incl. removed/left): unchanged, no duplicate", async () => {
    tables.players = [{ id: "p9", organizer_id: "o1", nickname: "Jingxuan", line_user_id: "UO" }];
    tables.session_players = [{ id: "sp9", session_id: "s1", player_id: "p9", status: "left", level: "ไก่โอ๊ค", games_played: 1, queued_at: "x", created_at: 0 }];
    await addSelf(org, "s1", { nickname: "Jingxuan", level: "ไก่แจ้" });
    expect(sps()).toEqual([expect.objectContaining({ id: "sp9", status: "left", level: "ไก่โอ๊ค" })]);
  });

  it("only on their own ก๊วน: super admin viewing someone else's ก๊วน is not offered and is refused", async () => {
    const admin = { ...org, id: "a1", line_user_id: "UA", role: "super_admin" as const };
    expect(await organizerSelf(admin, tables.sessions[0])).toBeNull();
    await expect(addSelf(admin, "s1", { nickname: "Admin", level: "ไก่แจ้" })).rejects.toMatchObject({ status: 403 });
    expect(tables.players ?? []).toHaveLength(0);
  });

  it("needs a level from this ก๊วน's list", async () => {
    await expect(addSelf(org, "s1", { nickname: "Jingxuan", level: "ไก่ชน" })).rejects.toMatchObject({ status: 400 });
    expect(tables.players ?? []).toHaveLength(0);
  });

  it("not capped at SELF_JOIN_CAP", async () => {
    tables.session_players = Array.from({ length: SELF_JOIN_CAP }, (_, i) => ({ id: `fsp${i}`, session_id: "s1", player_id: `f${i}`, status: "resting", created_at: i }));
    await addSelf(org, "s1", { nickname: "Jingxuan", level: "ไก่แจ้" });
    expect(sps()).toHaveLength(SELF_JOIN_CAP + 1);
  });
});

describe("ยังไม่มา / พัก / กลับบ้าน (arrived since the ก๊วน opened)", () => {
  const SP1 = "00000000-0000-4000-8000-000000000001";
  const join = async () => {
    tables.players = [{ id: "p1", organizer_id: "o1", nickname: "ทอม", line_user_id: "U1" }];
    tables.session_players = [{ id: SP1, session_id: "s1", player_id: "p1", status: "resting", arrived: false, level: "ไก่แจ้", games_played: 0, queued_at: "2026-11-11T10:00:00Z", created_at: 0 }];
    return viewerFor(CODE, account, null);
  };
  const me = () => sps()[0];

  it("พร้อม marks arrived; ไม่พร้อม after that stays arrived (😴 พัก)", async () => {
    const v = await join();
    await setOwnReady(CODE, v, true);
    expect(me()).toMatchObject({ status: "waiting", arrived: true });
    await setOwnReady(CODE, v, false);
    expect(me()).toMatchObject({ status: "resting", arrived: true });
  });

  it("start / reopen clears arrived for everyone not already พร้อม", async () => {
    await join();
    me().arrived = true;
    tables.session_players.push({ id: "sp2", session_id: "s1", player_id: "p2", status: "waiting", arrived: true, games_played: 0, queued_at: "x", created_at: 1 });
    tables.session_players.push({ id: "sp3", session_id: "s1", player_id: "p3", status: "left", arrived: true, games_played: 3, queued_at: "x", created_at: 2 });
    tables.sessions[0].status = "ended";
    await startSession("s1");
    expect(sps().map((r) => r.arrived)).toEqual([false, true, false]);
    expect(tables.sessions[0].status).toBe("live");
    tables.sessions[0].status = "ended";
    me().arrived = true;
    await reopenSession("s1", { play_date: "2099-01-01", start_time: "18:00", end_time: "21:00" });
    expect(me().arrived).toBe(false);
  });

  it("ไม่ไหวเลี้ยว: goes left even with 0 games (not deleted) and can't come back by themselves", async () => {
    const v = await join();
    await setOwnReady(CODE, v, true);
    await setOwnHome(CODE, v);
    expect(sps()).toEqual([expect.objectContaining({ id: SP1, status: "left", games_played: 0 })]);
    await expect(setOwnReady(CODE, v, true)).rejects.toMatchObject({ status: 403 });
    await expect(registerPlayer(CODE, account, { nickname: "ทอม", level: "ไก่แจ้" })).rejects.toMatchObject({ status: 403 });
    await setOwnHome(CODE, v); // already home: no change
    expect(me().status).toBe("left");
  });

  it("only the organizer's กลับมา brings them back (พร้อม, arrived)", async () => {
    const v = await join();
    await setOwnReady(CODE, v, true);
    await setOwnHome(CODE, v);
    await rejoin("s1", SP1);
    expect(me()).toMatchObject({ status: "waiting", arrived: true });
  });

  it("ไม่ไหวเลี้ยว refused while ยังไม่มา, during a started game, and in an ended ก๊วน", async () => {
    const v = await join();
    await expect(setOwnHome(CODE, v)).rejects.toMatchObject({ status: 400 });
    me().status = "playing";
    me().arrived = true;
    tables.matches = [{ id: "m1", session_id: "s1", status: "playing", started: true, court_no: 1, match_players: [{ player_id: "p1", team: "A" }] }];
    await expect(setOwnHome(CODE, v)).rejects.toMatchObject({ status: 400 });
    expect(me().status).toBe("playing");
    tables.matches = [];
    me().status = "waiting";
    tables.sessions[0].status = "ended";
    await expect(setOwnHome(CODE, v)).rejects.toMatchObject({ status: 400 });
    expect(me().status).toBe("waiting");
  });
});

describe("🛠 ผู้ช่วย (helper) per ก๊วน", () => {
  const T1 = "00000000-0000-4000-8000-0000000000t1".replace("t1", "a1");
  const setup = (helper: boolean, status = "waiting", line: string | null = "U1") => {
    tables.players = [{ id: "p1", organizer_id: "o1", nickname: "ทอม", line_user_id: line }];
    tables.session_players = [{ id: "sp1", session_id: "s1", player_id: "p1", status, helper, arrived: true, games_played: 0, queued_at: "x", created_at: 0 }];
    tables.queue_teams = [{ id: T1, session_id: "s1", position: 1, queue_team_players: [] }];
  };
  const post = (body: unknown) => manageRoute.POST(new Request("http://x/api", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ code: CODE }) });

  it("organizer grants / revokes; only LINE-linked members still in the ก๊วน", async () => {
    setup(false);
    await setHelper("s1", "sp1", true);
    expect(sps()[0].helper).toBe(true);
    await setHelper("s1", "sp1", false);
    expect(sps()[0].helper).toBe(false);
    setup(false, "waiting", null);
    await expect(setHelper("s1", "sp1", true)).rejects.toMatchObject({ status: 400 });
    setup(false, "left");
    await expect(setHelper("s1", "sp1", true)).rejects.toMatchObject({ status: 400 });
  });

  it("helper rights checked: logged in, in this ก๊วน, not left, flag on", async () => {
    setup(true);
    expect((await helperSession(CODE, account)).id).toBe("s1");
    await expect(helperSession(CODE, null)).rejects.toMatchObject({ status: 401 });
    await expect(helperSession(CODE, { ...account, lineId: "U2" })).rejects.toMatchObject({ status: 403 });
    setup(false);
    await expect(helperSession(CODE, account)).rejects.toMatchObject({ status: 403 });
    setup(true, "left");
    await expect(helperSession(CODE, account)).rejects.toMatchObject({ status: 403 });
    setup(true);
    tables.session_players = [];
    await expect(helperSession(CODE, account)).rejects.toMatchObject({ status: 403 });
  });

  it("non-court actions are not run by the shared court-action path", async () => {
    setup(true);
    for (const type of ["settings", "end_session", "remove", "rest", "level", "auto_start", "rank_reset", "helper", "add"]) expect(await runCourtAction("s1", { type })).toBe(false);
    expect(await runCourtAction("s1", { type: "team_delete", teamId: T1 })).toBe(true);
  });

  it("manage API: forbidden actions 403 and change nothing; not a helper 403; court action runs", async () => {
    setup(true);
    playerAccount = account;
    let r = await post({ type: "end_session" });
    expect(r.status).toBe(403);
    r = await post({ type: "rest", spId: "sp1", resting: true });
    expect(r.status).toBe(403);
    expect(sps()[0].status).toBe("waiting");
    expect(tables.sessions[0].status).toBe("live");
    sps()[0].helper = false;
    r = await post({ type: "team_delete", teamId: T1 });
    expect(r.status).toBe(403);
    expect(tables.queue_teams).toHaveLength(1);
    playerAccount = null;
    r = await post({ type: "team_delete", teamId: T1 });
    expect(r.status).toBe(401);
    sps()[0].helper = true;
    playerAccount = account;
    r = await post({ type: "team_delete", teamId: T1 });
    expect(r.status).toBe(200);
    expect(tables.queue_teams).toHaveLength(0);
    expect((await r.json()).session.id).toBe("");
    tables.sessions[0].status = "ended";
    expect((await post({ type: "fill" })).status).toBe(400);
  });
});


describe("ไม่พร้อม (พัก) while in several waiting teams", () => {
  it("leaves every team: shared teams keep their other 3, a team of only them is deleted", async () => {
    const others = ["a", "b", "c", "d", "e", "f"];
    tables.players = ["x", ...others].map((id) => ({ id, organizer_id: "o1", nickname: id }));
    tables.session_players = ["x", ...others].map((id, i) => ({ id: `sp-${id}`, session_id: "s1", player_id: id, status: "waiting", arrived: true, level: "ไก่แจ้", games_played: 0, queued_at: "2026-12-08T10:00:00Z", created_at: i }));
    const members: Record<string, string[]> = { T1: ["x", "a", "b", "c"], T2: ["x"], T3: ["x", "d", "e", "f"] };
    const tp = (team_id: string, ids: string[]) => ids.map((player_id, i) => ({ session_id: "s1", team_id, player_id, team: i < 2 ? "A" : "B" }));
    tables.queue_teams = Object.entries(members).map(([id, ids], i) => ({ id, session_id: "s1", position: i + 1, created_at: i, queue_team_players: tp(id, ids) }));
    tables.queue_team_players = Object.entries(members).flatMap(([id, ids]) => tp(id, ids));

    await setResting("s1", "sp-x", true);

    const rows = tables.queue_team_players;
    expect(rows.filter((r) => r.player_id === "x")).toEqual([]);
    expect(rows.filter((r) => r.team_id === "T1")).toHaveLength(3);
    expect(rows.filter((r) => r.team_id === "T3")).toHaveLength(3);
    expect(tables.queue_teams.map((t) => t.id)).toEqual(["T1", "T3"]);
    expect(sps().find((r) => r.player_id === "x")?.status).toBe("resting");
  });
});

describe("team_save: organizer picks the pairs", () => {
  const P = ["1", "2", "3", "4", "5"].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
  const [a, b, c, d, e] = P;
  const LV: Record<string, string> = { [a]: "ไก่แจ้", [b]: "ไก่แจ้", [c]: "ลูกเจี๊ยบ", [d]: "ลูกเจี๊ยบ", [e]: "ไก่โอ๊ค" };
  beforeEach(() => {
    tables.players = P.map((id) => ({ id, organizer_id: "o1", nickname: id }));
    tables.session_players = P.map((id, i) => ({ id: `sp-${i}`, session_id: "s1", player_id: id, status: "waiting", arrived: true, level: LV[id], games_played: 0, queued_at: "2026-12-08T10:00:00Z", created_at: i }));
  });
  const saved = () => rpcCalls.filter((x) => x.name === "set_queue_team").map((x) => x.args);

  it("teamA/teamB given: passed to set_queue_team exactly as arranged (order kept, no rebalancing)", async () => {
    await runCourtAction("s1", { type: "team_save", teamId: null, playerIds: [a, b, c, d], teamA: [d, a], teamB: [b, c] });
    expect(saved()).toEqual([{ p_session: "s1", p_team: null, p_team_a: [d, a], p_team_b: [b, c] }]);
  });

  it("editing an existing team with sides: same team id, the new pairs", async () => {
    const T = "00000000-0000-4000-8000-0000000000f1";
    await runCourtAction("s1", { type: "team_save", teamId: T, playerIds: [a, b, c, e], teamA: [a, e], teamB: [c, b] });
    expect(saved()).toEqual([{ p_session: "s1", p_team: T, p_team_a: [a, e], p_team_b: [c, b] }]);
  });

  it("helper via the manage API: sides are kept", async () => {
    tables.players.find((p) => p.id === a)!.line_user_id = "U1";
    tables.session_players.find((r) => r.player_id === a)!.helper = true;
    playerAccount = account;
    const r = await manageRoute.POST(
      new Request("http://x/api", { method: "POST", body: JSON.stringify({ type: "team_save", teamId: null, playerIds: [a, b, c, d], teamA: [c, a], teamB: [d, b] }) }),
      { params: Promise.resolve({ code: CODE }) },
    );
    playerAccount = null;
    expect(r.status).toBe(200);
    expect(saved()).toEqual([{ p_session: "s1", p_team: null, p_team_a: [c, a], p_team_b: [d, b] }]);
  });

  it("sides that don't match the 4 picked: 400 จัดทีมละ 2 คนให้ครบ, nothing saved", async () => {
    const bad = [
      { teamA: [a, e], teamB: [c, d] },
      { teamA: [a, b, c], teamB: [d] },
      { teamA: [a, a], teamB: [c, d] },
      { teamA: [a, b], teamB: undefined },
      { teamA: "x", teamB: [c, d] },
    ];
    for (const s of bad)
      await expect(runCourtAction("s1", { type: "team_save", teamId: null, playerIds: [a, b, c, d], ...s })).rejects.toMatchObject({ status: 400, message: "จัดทีมละ 2 คนให้ครบ" });
    expect(saved()).toEqual([]);
  });

  it("no sides: still the balanced split", async () => {
    await runCourtAction("s1", { type: "team_save", teamId: null, playerIds: [a, b, c, d] });
    const [x] = saved();
    const strong = (ids: unknown) => (ids as string[]).filter((id) => id === a || id === b).length;
    expect(strong(x.p_team_a)).toBe(1);
    expect(strong(x.p_team_b)).toBe(1);
  });
});
