/**
 * Games are stored by the REAL court number (matches.court_no = "คอร์ท 5"), so the organizer may add, close, reorder or
 * renumber courts mid-session without any game moving; a court with a game cannot be removed. Runs the real engine
 * against a tiny in-memory stand-in for the Supabase client; the two RPCs mirror the SQL in
 * 20261208000017_real_court_numbers.sql (claim_court refuses a court not in the list, set_court_numbers refuses
 * removing a court that has a game).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
let seq = 0;
const rows = (t: string) => (tables[t] ??= []);

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: { kind: "select" | "update" | "delete"; patch?: Row } = { kind: "select" };
  let cols = "";
  let one: "single" | "maybe" | null = null;
  const embed = (r: Row): Row => {
    const out = { ...r };
    if (cols.includes("match_players(")) out.match_players = rows("match_players").filter((x) => x.match_id === r.id);
    if (cols.includes("queue_team_players(")) out.queue_team_players = rows("queue_team_players").filter((x) => x.team_id === r.id);
    if (cols.includes("players(") && table === "session_players") out.players = rows("players").find((p) => p.id === r.player_id) ?? null;
    return out;
  };
  const run = () => {
    let out = rows(table).filter((r) => filters.every((f) => f(r)));
    if (op.kind === "update") out.forEach((r) => Object.assign(r, op.patch));
    if (op.kind === "delete") tables[table] = rows(table).filter((r) => !out.includes(r));
    out = out.map(embed);
    if (one) return out.length ? { data: out[0], error: null } : one === "single" ? { data: null, error: { message: "no rows" } } : { data: null, error: null };
    return { data: out, error: null };
  };
  const q = {
    select: (c?: string) => ((cols = c ?? ""), q),
    update: (patch: Row) => ((op = { kind: "update", patch }), q),
    delete: () => ((op = { kind: "delete" }), q),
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

const live = (sid: string) => rows("matches").filter((m) => m.session_id === sid && m.status === "playing");
/** Optional hook: something that happens "concurrently" right before set_court_numbers takes its lock. */
let beforeSetCourts: (() => void) | null = null;

const rpc = async (name: string, a: Row) => {
  if (name === "claim_queue_team") {
    const s = rows("sessions").find((x) => x.id === a.p_session)!;
    if (s.status !== "live" || !(s.court_numbers as number[]).includes(a.p_court as number)) return { data: null, error: null };
    if (live(s.id as string).some((m) => m.court_no === a.p_court)) return { data: null, error: null };
    const id = `m${++seq}`;
    rows("matches").push({ id, session_id: s.id, court_no: a.p_court, status: "playing", started: a.p_started, started_at: "t" });
    for (const [team, ids] of [["A", a.p_team_a], ["B", a.p_team_b]] as const)
      for (const pid of ids as string[]) {
        rows("match_players").push({ match_id: id, player_id: pid, team });
        rows("session_players").find((x) => x.player_id === pid)!.status = "playing";
      }
    return { data: id, error: null };
  }
  if (name === "set_court_numbers") {
    beforeSetCourts?.();
    const nums = a.p_numbers as number[];
    const blocked = [...new Set(live(a.p_session as string).map((m) => m.court_no as number).filter((c) => !nums.includes(c)))].sort((x, y) => x - y);
    if (!blocked.length) Object.assign(rows("sessions").find((x) => x.id === a.p_session)!, { courts: nums.length, court_numbers: nums });
    return { data: blocked, error: null };
  }
  return { data: null, error: null };
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../src/lib/db", () => ({ db: () => ({ from: query, rpc }), audit: vi.fn() }));

const { buildState, dealCourt, fillCourts, updateSettings } = await import("../src/lib/engine");
const { myCourtsFirst, myStatus } = await import("../src/lib/my-status");

const session = () => rows("sessions")[0];
const state = () => buildState(session());

/** A game on each listed court (4 players each), plus `waiting` free players. */
function setup(numbers: number[], gamesOn: number[], waiting = 0) {
  for (const k of Object.keys(tables)) delete tables[k];
  tables.sessions = [{ id: "s1", organizer_id: "o1", name: "ก๊วน", status: "live", auto_start: false, courts: numbers.length, court_numbers: numbers, total_price: 0, levels: ["A", "B"], rank_reset_at: null }];
  let n = 0;
  const player = (status: string) => {
    const id = `p${++n}`;
    rows("players").push({ id, nickname: id });
    rows("session_players").push({ id: `sp${n}`, session_id: "s1", player_id: id, status, games_played: 0, queued_at: `2026-01-01T00:00:${String(n).padStart(2, "0")}Z`, level: "A" });
    return id;
  };
  for (const c of gamesOn) {
    const id = `g${c}`;
    rows("matches").push({ id, session_id: "s1", court_no: c, status: "playing", started: true, started_at: "t" });
    for (const team of ["A", "A", "B", "B"]) rows("match_players").push({ match_id: id, player_id: player("playing"), team });
  }
  for (let i = 0; i < waiting; i++) player("waiting");
}

const courtsOf = async () => (await state()).courts.map((c) => [c.courtNo, c.match?.id ?? null]);

beforeEach(() => {
  beforeSetCourts = null;
});

describe("courts keep their real number while the organizer edits the list", () => {
  it("adding a court in front ([3,4,5] -> [2,3,4,5]) keeps every game on its real court", async () => {
    setup([3, 4, 5], [3, 4, 5]);
    expect(await courtsOf()).toEqual([[3, "g3"], [4, "g4"], [5, "g5"]]);
    await updateSettings("s1", { court_numbers: ["2", "3", "4", "5"] });
    expect(session()).toMatchObject({ courts: 4, court_numbers: [2, 3, 4, 5] });
    expect(await courtsOf()).toEqual([[2, null], [3, "g3"], [4, "g4"], [5, "g5"]]);
    expect(rows("matches").map((m) => m.court_no)).toEqual([3, 4, 5]);
  });

  it("saves courts ascending whatever order they were typed in, and labels courts by their number", async () => {
    setup([3, 4, 5], [4]);
    await updateSettings("s1", { court_numbers: [9, 5, 4] });
    expect(session().court_numbers).toEqual([4, 5, 9]);
    const st = await state();
    expect(st.courts.map((c) => [c.courtNo, c.label, c.match?.id ?? null])).toEqual([[4, 4, "g4"], [5, 5, null], [9, 9, null]]);
    expect(st.session.court_numbers).toEqual([4, 5, 9]);
  });

  it("a session saved unsorted before the rule ([3,4,5,2]) shows ascending", async () => {
    setup([3, 4, 5, 2], [4]);
    expect(await courtsOf()).toEqual([[2, null], [3, null], [4, "g4"], [5, null]]);
    expect((await state()).session.court_numbers).toEqual([2, 3, 4, 5]);
  });

  it("closing a middle court that is empty works; the others keep their games", async () => {
    setup([3, 4, 5], [3, 5]);
    await updateSettings("s1", { court_numbers: [3, 5] });
    expect(await courtsOf()).toEqual([[3, "g3"], [5, "g5"]]);
  });

  it("closing a court that has a game is refused with a clear 400", async () => {
    setup([3, 4, 5], [4]);
    await expect(updateSettings("s1", { court_numbers: [3, 5] })).rejects.toMatchObject({ status: 400, message: "คอร์ท 4 มีเกมอยู่ ลบหรือเปลี่ยนเลขไม่ได้ รอจบเกมก่อน" });
    expect(session().court_numbers).toEqual([3, 4, 5]);
  });

  it("renumbering a court that has a game away is refused too (a รอเริ่ม game counts)", async () => {
    setup([3, 4, 5], [3]);
    rows("matches")[0].started = false;
    await expect(updateSettings("s1", { court_numbers: [6, 4, 5] })).rejects.toMatchObject({ status: 400 });
    expect(session().court_numbers).toEqual([3, 4, 5]);
  });

  it("a game that starts on a court while it is being closed: the locked server check still refuses", async () => {
    setup([3, 4], [3]);
    beforeSetCourts = () => rows("matches").push({ id: "late", session_id: "s1", court_no: 4, status: "playing", started: false, started_at: "t" });
    await expect(updateSettings("s1", { court_numbers: [3] })).rejects.toMatchObject({ status: 400, message: expect.stringContaining("คอร์ท 4") });
    expect(session().court_numbers).toEqual([3, 4]);
  });
});

describe("dealing / filling use the real court number", () => {
  it("จัดคู่ on court 7 puts the team on court 7", async () => {
    setup([5, 7], [], 4);
    await dealCourt("s1", 7);
    expect(live("s1").map((m) => m.court_no)).toEqual([7]);
    expect(await courtsOf()).toEqual([[5, null], [7, expect.any(String)]]);
  });

  it("a court number that is not in the session is refused", async () => {
    setup([5, 7], [], 4);
    await expect(dealCourt("s1", 1)).rejects.toMatchObject({ status: 400 });
    expect(live("s1")).toHaveLength(0);
  });

  it("fill takes the lowest-numbered empty court first, even if the stored list is unsorted", async () => {
    setup([9, 2], [], 4);
    expect(await fillCourts("s1")).toEqual([2]);
    expect(live("s1")[0].court_no).toBe(2);
  });

  it("fill with a stored [3,4,5,2] and court 3 busy goes 2, 4, 5 in that order", async () => {
    setup([3, 4, 5, 2], [3], 8);
    expect(await fillCourts("s1")).toEqual([2, 4, 5]); // the 3rd team mixes in court 3's players (รอเริ่ม)
  });
});

describe("a player on a started court and a รอเริ่ม court sees the court they are playing on", () => {
  it("[3,4,5] with a game on 3, organizer adds court 2 and deals it: court 3's players still see คอร์ท 3", async () => {
    setup([3, 4, 5], [3]);
    await updateSettings("s1", { court_numbers: ["3", "4", "5", "2"] });
    await dealCourt("s1", 2); // nobody else free: court 3's four go on court 2 as รอเริ่ม (courts mix)
    const st = await state();
    expect(st.courts.find((c) => c.courtNo === 2)?.match?.started).toBe(false);
    expect(st.courts.find((c) => c.courtNo === 3)?.match?.id).toBe("g3");
    for (const pid of ["p1", "p2", "p3", "p4"]) expect(myStatus(st, pid)).toMatchObject({ kind: "court", courtNo: 3, label: 3, started: true });
    expect(myCourtsFirst(st.courts, "p1").map((c) => c.courtNo)).toEqual([3, 2, 4, 5]);
  });
});
