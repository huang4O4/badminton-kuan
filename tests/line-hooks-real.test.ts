/**
 * The engine with the REAL line-notify (no mock): LINE being down never blocks or breaks a court placement.
 * fetch rejects for every LINE call; the scheduled after-callback still resolves.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, type Row } from "./support/fake-db";

const { pending } = vi.hoisted(() => ({ pending: [] as (() => unknown)[] }));
let seq = 0;

const fake = createFakeDb({
  rpc: {
    claim_queue_team: (a: Row) => {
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
    // grant everything, so the push is really attempted (and fails)
    reserve_line_push: (a: { p_n: number }) => a.p_n,
  },
});
const rows = fake.rows;

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn((fn: () => unknown) => void pending.push(fn)) }));
vi.mock("../src/lib/db", () => ({ db: () => fake.client, audit: vi.fn() }));

const { fillCourts } = await import("../src/lib/engine");

const fetchMock = vi.fn(async () => {
  throw new TypeError("fetch failed");
});

beforeEach(() => {
  pending.length = 0;
  seq = 0;
  process.env.NEXT_PUBLIC_SITE_URL = "https://kuan.test";
  process.env.LINE_MESSAGING_TOKEN = "tok";
  process.env.LINE_MESSAGING_SECRET = "sec";
  process.env.LINE_OA_ID = "@603hlyhr";
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake.reset({
    sessions: [{ id: "s1", organizer_id: "o1", name: "ก๊วน", share_code: "abcdefghjk", status: "live", auto_start: false, line_notify: true, courts: 1, court_numbers: [5], total_price: 0, levels: ["A", "B"], rank_reset_at: null }],
  });
  for (let i = 1; i <= 4; i++) {
    rows("players").push({ id: `p${i}`, organizer_id: "o1", nickname: `P${i}`, line_user_id: `U${i}`, line_friend: true });
    rows("session_players").push({ id: `sp${i}`, session_id: "s1", player_id: `p${i}`, status: "waiting", games_played: 0, queued_at: `2026-01-01T00:00:0${i}Z`, level: "A" });
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.LINE_MESSAGING_TOKEN;
  delete process.env.LINE_MESSAGING_SECRET;
  delete process.env.LINE_OA_ID;
});

describe("LINE down", () => {
  it("LINE down: fillCourts still fills the court and the after-callback resolves", async () => {
    expect(await fillCourts("s1")).toEqual([5]);
    expect(pending).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled(); // nothing sent before the response
    await expect(Promise.resolve(pending[0]())).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalled(); // LINE was really tried, and failed quietly
    expect(rows("matches")).toHaveLength(1);
  });

  it("LINE not configured: nothing is scheduled", async () => {
    delete process.env.LINE_OA_ID;
    expect(await fillCourts("s1")).toEqual([5]);
    expect(pending).toHaveLength(0);
  });
});
