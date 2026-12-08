/** GET /api/auth/line/login: bot_prompt=aggressive only when LINE notify is configured. */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));

const { GET } = await import("../src/app/api/auth/line/login/route");

const botPrompt = async (query = "?player=abcdefghjk") => {
  const res = await GET(new NextRequest(`https://kuan.test/api/auth/line/login${query}`));
  return new URL(res.headers.get("location")!).searchParams.get("bot_prompt");
};

beforeEach(() => {
  process.env.LINE_CHANNEL_ID = "1";
  process.env.NEXT_PUBLIC_SITE_URL = "https://kuan.test";
  process.env.LINE_MESSAGING_TOKEN = "tok";
  process.env.LINE_MESSAGING_SECRET = "sec";
  process.env.LINE_OA_ID = "@603hlyhr";
});

describe("LINE login authorize URL", () => {
  it("adds bot_prompt=aggressive when LINE notify is configured", async () => {
    expect(await botPrompt()).toBe("aggressive");
  });

  it("adds bot_prompt on organizer login too", async () => {
    expect(await botPrompt("")).toBe("aggressive");
  });

  it("no bot_prompt when not configured", async () => {
    delete process.env.LINE_OA_ID;
    expect(await botPrompt()).toBeNull();
  });
});
