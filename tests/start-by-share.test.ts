/**
 * Share page ▶ เริ่มเกม (startMatchByShareCode) against a tiny in-memory stand-in for the Supabase client: only the
 * sessions / matches lookups it makes and the start_game RPC.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let one = false;
  const run = () => {
    const out = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
    return one ? { data: out[0] ?? null, error: null } : { data: out, error: null };
  };
  const q = {
    select: () => q,
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    maybeSingle: () => ((one = true), q),
    single: () => ((one = true), q),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
  };
  return q;
}

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../src/lib/player-auth", () => ({ getPlayerAccount: async () => null }));
let rpcResult = "ok";
const rpcCalls: { name: string; args: Row }[] = [];
vi.mock("../src/lib/db", () => ({
  db: () => ({
    from: query,
    rpc: async (name: string, args: Row) => {
      rpcCalls.push({ name, args });
      if (name === "start_game" && rpcResult === "ok") {
        const m = tables.matches.find((x) => x.id === args.p_match);
        if (m) m.started = true;
      }
      return { data: rpcResult, error: null };
    },
  }),
  audit: vi.fn(),
}));

const { startMatchByShareCode } = await import("../src/lib/engine");

const CODE = "abcdefghjk";
const MATCH = "11111111-1111-4111-8111-111111111111";
const four = ["p1", "p2", "p3", "p4"];
const player = (playerId: string) => ({ isOrganizer: false, player: { playerId } as never });
const organizer = { isOrganizer: true, player: null };
const starts = () => rpcCalls.filter((c) => c.name === "start_game");

beforeEach(() => {
  rpcResult = "ok";
  rpcCalls.length = 0;
  tables.sessions = [{ id: "s1", share_code: CODE, status: "live" }];
  tables.matches = [{ id: MATCH, session_id: "s1", status: "playing", started: false, match_players: four.map((player_id) => ({ player_id })) }];
});

describe("▶ เริ่มเกม จากหน้าแชร์", () => {
  it("one of the 4 players starts the รอเริ่ม game", async () => {
    await expect(startMatchByShareCode(CODE, MATCH, player("p3"))).resolves.toEqual({ started: true });
    expect(starts()).toEqual([{ name: "start_game", args: { p_session: "s1", p_match: MATCH } }]);
    expect(tables.matches[0].started).toBe(true);
  });

  it("the organizer may start it too", async () => {
    await expect(startMatchByShareCode(CODE, MATCH, organizer)).resolves.toEqual({ started: true });
    expect(starts()).toHaveLength(1);
  });

  it("a player not in this game is refused (403) and nothing starts", async () => {
    await expect(startMatchByShareCode(CODE, MATCH, player("p9"))).rejects.toMatchObject({ status: 403, message: "กดเริ่มได้เฉพาะผู้เล่นในเกมนี้" });
    await expect(startMatchByShareCode(CODE, MATCH, { isOrganizer: false, player: null })).rejects.toMatchObject({ status: 403 });
    expect(starts()).toHaveLength(0);
  });

  it("already started (someone else pressed first): started=false, not an error, no RPC", async () => {
    tables.matches[0].started = true;
    await expect(startMatchByShareCode(CODE, MATCH, player("p1"))).resolves.toEqual({ started: false });
    expect(starts()).toHaveLength(0);
  });

  it("no longer on court (cancelled / finished): started=false", async () => {
    tables.matches[0].status = "cancelled";
    await expect(startMatchByShareCode(CODE, MATCH, player("p1"))).resolves.toEqual({ started: false });
    expect(starts()).toHaveLength(0);
  });

  it("lost a race inside the RPC: started=false", async () => {
    rpcResult = "gone";
    await expect(startMatchByShareCode(CODE, MATCH, player("p1"))).resolves.toEqual({ started: false });
  });

  it("one of the 4 still playing on another court: 409 busy message", async () => {
    rpcResult = "busy";
    await expect(startMatchByShareCode(CODE, MATCH, player("p1"))).rejects.toMatchObject({ status: 409, message: expect.stringContaining("คอร์ทอื่น") });
  });

  it("session not live / unknown code / unknown match", async () => {
    await expect(startMatchByShareCode("zzzzzzzzzz", MATCH, organizer)).rejects.toMatchObject({ status: 404 });
    await expect(startMatchByShareCode(CODE, "22222222-2222-4222-8222-222222222222", organizer)).rejects.toMatchObject({ status: 404 });
    tables.sessions[0].status = "ended";
    await expect(startMatchByShareCode(CODE, MATCH, organizer)).rejects.toMatchObject({ status: 400 });
  });
});
