import { describe, expect, it } from "vitest";
import { canEndMatch, completePlayerLogin, loginFlow, playerLoginState, type PlayersTableClient } from "../src/lib/player-flow";

describe("who may end a game from the share page", () => {
  const four = ["p1", "p2", "p3", "p4"];
  it("one of the 4 players in the match", () => {
    expect(canEndMatch(four, { isOrganizer: false, playerId: "p3" })).toBe(true);
  });
  it("a logged-in player who is not in the match: no", () => {
    expect(canEndMatch(four, { isOrganizer: false, playerId: "p9" })).toBe(false);
  });
  it("not logged in / not registered: no", () => {
    expect(canEndMatch(four, { isOrganizer: false, playerId: null })).toBe(false);
  });
  it("the organizer: any game", () => {
    expect(canEndMatch(four, { isOrganizer: true, playerId: null })).toBe(true);
  });
});

describe("LINE login flow is chosen by the OAuth state", () => {
  it("player state round-trips with its share code", () => {
    const st = playerLoginState("djuf4wj8a8", crypto.randomUUID());
    expect(loginFlow(st)).toEqual({ kind: "player", code: "djuf4wj8a8" });
  });
  it("a plain uuid is the organizer login", () => {
    expect(loginFlow(crypto.randomUUID())).toEqual({ kind: "organizer" });
  });
  it("malformed player states fall back to organizer (which still needs the allowlist)", () => {
    expect(loginFlow("p.BAD/../x.12345678")).toEqual({ kind: "organizer" });
    expect(loginFlow("p.abc.12345678")).toEqual({ kind: "organizer" }); // code too short
  });
  it("rejects a bad share code when building the state", () => {
    expect(() => playerLoginState("../evil", "x")).toThrow();
  });
});

describe("player login never creates organizer / approval rows", () => {
  it("only updates the LINE name/picture on players rows", async () => {
    const calls: { table: string; op: string; patch?: unknown; where?: [string, string] }[] = [];
    const fake = {
      from(table: string) {
        const q = {
          update(patch: Record<string, unknown>) {
            return { eq: async (col: string, v: string) => (calls.push({ table, op: "update", patch, where: [col, v] }), { error: null }) };
          },
          insert(row: unknown) { calls.push({ table, op: "insert", patch: row }); return { error: null }; },
          upsert(row: unknown) { calls.push({ table, op: "upsert", patch: row }); return { error: null }; },
        };
        return q;
      },
      rpc(name: string) { calls.push({ table: `rpc:${name}`, op: "rpc" }); return { error: null }; },
    };
    await completePlayerLogin(fake as unknown as PlayersTableClient, { lineId: "U123", name: "จอนนี่", picture: "https://profile.line-scdn.net/x" });
    expect(calls).toEqual([{ table: "players", op: "update", patch: { line_name: "จอนนี่", picture_url: "https://profile.line-scdn.net/x" }, where: ["line_user_id", "U123"] }]);
    expect(calls.some((c) => c.table === "organizers" || c.table === "access_requests")).toBe(false);
  });
});
