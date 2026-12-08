/** Player JWT: optional `friend` claim round-trips; tokens without it still verify (friend undefined). */
import { beforeEach, describe, expect, it, vi } from "vitest";

let token: string | undefined;

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (token ? { value: token } : undefined) }) }));

const { createPlayerToken, getPlayerAccount } = await import("../src/lib/player-auth");

beforeEach(() => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-32";
  token = undefined;
});

describe("player JWT friend claim", () => {
  it("friend claim round-trips", async () => {
    token = await createPlayerToken({ lineId: "U1", name: "a", picture: null, friend: true });
    const account = await getPlayerAccount();
    expect(account).toMatchObject({ lineId: "U1", friend: true });
  });

  it("friend=false round-trips", async () => {
    token = await createPlayerToken({ lineId: "U1", name: "a", picture: null, friend: false });
    expect((await getPlayerAccount())!.friend).toBe(false);
  });

  it("no claim -> friend undefined (old cookies still work)", async () => {
    token = await createPlayerToken({ lineId: "U1", name: "a", picture: null });
    const account = await getPlayerAccount();
    expect(account).toMatchObject({ lineId: "U1", name: "a" });
    expect(account!.friend).toBeUndefined();
  });
});
