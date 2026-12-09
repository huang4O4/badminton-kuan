/** ผู้เล่น page profile sheet: playerStats() + GET /api/players/[id] (organizer-scoped, 404 for someone else's player). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, type Row } from "./support/fake-db";

const fake = createFakeDb();
let user = { id: "org1", role: "organizer" };

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../src/lib/db", () => ({ db: () => fake.client, audit: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: () => fake.client, audit: vi.fn() }));
vi.mock("@/lib/auth", async () => {
  const real = await vi.importActual<typeof import("../src/lib/auth")>("../src/lib/auth");
  return { HttpError: real.HttpError, handleApiError: real.handleApiError, apiUser: async () => user, assertSameOrigin: () => {} };
});

const { playerStats } = await import("../src/lib/player-stats");
const { GET } = await import("../src/app/api/players/[id]/route");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = id(1);
const MATE = id(2);
const OPP1 = id(3);
const OPP2 = id(4);
const OTHER_ORG_PLAYER = id(9);

/** finished/cancelled match in session `sid`; I play on `myTeam` */
const match = (n: number, sid: string, status: string, winner: "A" | "B" | null, myTeam: "A" | "B" = "A"): { m: Row; mp: Row[] } => {
  const other = myTeam === "A" ? "B" : "A";
  return {
    m: { id: `m${n}`, session_id: sid, status, winner_team: winner, ended_at: null },
    mp: [
      { match_id: `m${n}`, player_id: ME, team: myTeam },
      { match_id: `m${n}`, player_id: MATE, team: myTeam },
      { match_id: `m${n}`, player_id: OPP1, team: other },
      { match_id: `m${n}`, player_id: OPP2, team: other },
    ],
  };
};

function seed() {
  const ms = [
    match(1, "s1", "finished", "A"), // win
    match(2, "s1", "finished", "A", "B"), // loss
    match(3, "s2", "finished", "B", "B"), // win
    match(4, "s2", "finished", null), // game, no winner
    match(5, "s2", "cancelled", "A"), // never counts
    match(6, "s2", "playing", null), // never counts
  ];
  // a finished game in my session that I did not play in
  const notMine = { m: { id: "m7", session_id: "s1", status: "finished", winner_team: "A" }, mp: [{ match_id: "m7", player_id: MATE, team: "A" }, { match_id: "m7", player_id: OPP1, team: "B" }] };
  fake.reset({
    players: [
      { id: ME, organizer_id: "org1", nickname: "บอล" },
      { id: MATE, organizer_id: "org1", nickname: "เอ" },
      { id: OTHER_ORG_PLAYER, organizer_id: "org2", nickname: "ซี" },
    ],
    sessions: [
      { id: "s1", organizer_id: "org1", play_date: "2026-11-20" },
      { id: "s2", organizer_id: "org1", play_date: "2026-12-05" },
      { id: "s3", organizer_id: "org1", play_date: "2026-12-08" }, // joined, no games yet
      { id: "sx", organizer_id: "org2", play_date: "2026-12-09" }, // another organizer's ก๊วน
    ],
    session_players: [
      { id: "sp1", session_id: "s1", player_id: ME },
      { id: "sp2", session_id: "s2", player_id: ME },
      { id: "sp3", session_id: "s3", player_id: ME },
      { id: "spx", session_id: "sx", player_id: ME },
      { id: "sp9", session_id: "sx", player_id: OTHER_ORG_PLAYER },
    ],
    matches: [...ms.map((x) => x.m), notMine.m, { id: "mx", session_id: "sx", status: "finished", winner_team: "A" }],
    match_players: [...ms.flatMap((x) => x.mp), ...notMine.mp, { match_id: "mx", player_id: ME, team: "A" }],
  });
}

beforeEach(() => {
  user = { id: "org1", role: "organizer" };
  seed();
});

describe("playerStats", () => {
  it("counts wins, losses, no-winner games; excludes cancelled/playing and other organizers' ก๊วน", async () => {
    const s = await playerStats("org1", ME);
    expect(s).toEqual({ sessions: 3, games: 4, wins: 2, losses: 1, winRate: 2 / 3, matches: 3, lastPlayed: "2026-12-05" });
  });

  it("a player with no games has zeros and no last-played date", async () => {
    const s = await playerStats("org1", MATE);
    expect(s).toMatchObject({ sessions: 0, games: 0, wins: 0, losses: 0, winRate: 0, matches: 0, lastPlayed: null });
  });

  it("404s for another organizer's player", async () => {
    await expect(playerStats("org1", OTHER_ORG_PLAYER)).rejects.toMatchObject({ status: 404 });
  });

  it("404s for a malformed id without querying", async () => {
    await expect(playerStats("org1", "not-a-uuid")).rejects.toMatchObject({ status: 404 });
  });
});

describe("GET /api/players/[id]", () => {
  const call = (pid: string) => GET(new Request(`https://kuan.test/api/players/${pid}`), { params: Promise.resolve({ id: pid }) });

  it("returns the stats for the organizer's own player", async () => {
    const res = await call(ME);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sessions: 3, games: 4, wins: 2, losses: 1 });
  });

  it("returns 404 for another organizer's player", async () => {
    const res = await call(OTHER_ORG_PLAYER);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "ไม่พบผู้เล่น" });
  });

  it("returns 404 when the other organizer asks for my player", async () => {
    user = { id: "org2", role: "organizer" };
    expect((await call(ME)).status).toBe(404);
  });

  it("returns 500 (not data) when the DB fails", async () => {
    fake.failTable = "matches";
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call(ME)).status).toBe(500);
  });
});
