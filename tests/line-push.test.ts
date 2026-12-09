import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  addFriendUrl,
  classifyPush,
  getBotFriend,
  getFriendFlag,
  getLineUsage,
  lineConfigured,
  lineMonthlyLimit,
  pushText,
} from "@/lib/line-push";

const queue: { path: string; status: number; body: unknown }[] = [];
const fetchMock = vi.fn(async (url: string) => {
  const path = new URL(url).pathname;
  const i = queue.findIndex((q) => q.path === path);
  if (i < 0) throw new Error(`no response queued for ${path}`);
  const [q] = queue.splice(i, 1);
  return new Response(JSON.stringify(q.body), { status: q.status });
});
function respond(path: string, status: number, body: unknown) {
  queue.push({ path, status, body });
}

beforeEach(() => {
  queue.length = 0;
  fetchMock.mockClear();
  process.env.LINE_MESSAGING_TOKEN = "tok";
  process.env.LINE_MESSAGING_SECRET = "sec";
  process.env.LINE_OA_ID = "@603hlyhr";
  delete process.env.LINE_MONTHLY_LIMIT;
  vi.stubGlobal("fetch", fetchMock);
});

type Init = { method: string; headers: Record<string, string>; body: string; signal: AbortSignal };
function call(i: number): [string, Init] {
  return fetchMock.mock.calls[i] as unknown as [string, Init];
}

describe("line-push", () => {
  it("pushText posts one text message with the channel token", async () => {
    respond("/v2/bot/message/push", 200, {});
    expect(await pushText("U1", "hi")).toBe("sent");
    const [url, init] = call(0);
    expect(url).toBe("https://api.line.me/v2/bot/message/push");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({ to: "U1", messages: [{ type: "text", text: "hi" }] });
  });
  it("monthly limit -> quota; rate limit / 4xx / network -> failed", async () => {
    expect(classifyPush(429, { message: "You have reached your monthly limit." })).toBe("quota");
    expect(classifyPush(429, { message: "The API rate limit has been exceeded. Try again later." })).toBe("failed");
    expect(classifyPush(400, { message: "Failed to send messages" })).toBe("failed");
    fetchMock.mockRejectedValueOnce(new Error("down"));
    await expect(pushText("U1", "hi")).resolves.toBe("failed");
  });
  it("getLineUsage combines quota + consumption", async () => {
    respond("/v2/bot/message/quota/consumption", 200, { totalUsage: 42 });
    respond("/v2/bot/message/quota", 200, { type: "limited", value: 300 });
    expect(await getLineUsage()).toEqual({ limit: 300, used: 42 });
  });
  it("getLineUsage: unlimited plan -> limit null", async () => {
    respond("/v2/bot/message/quota/consumption", 200, { totalUsage: 42 });
    respond("/v2/bot/message/quota", 200, { type: "none" });
    expect(await getLineUsage()).toEqual({ limit: null, used: 42 });
  });
  it("getLineUsage: any HTTP failure -> null", async () => {
    respond("/v2/bot/message/quota/consumption", 200, { totalUsage: 42 });
    respond("/v2/bot/message/quota", 500, {});
    expect(await getLineUsage()).toBeNull();
  });
  it("getFriendFlag uses the login access token", async () => {
    respond("/friendship/v1/status", 200, { friendFlag: true });
    expect(await getFriendFlag("at")).toBe(true);
    const [url, init] = call(0);
    expect(url).toBe("https://api.line.me/friendship/v1/status");
    expect(init.headers.Authorization).toBe("Bearer at");
    respond("/friendship/v1/status", 401, {});
    expect(await getFriendFlag("bad")).toBeNull();
  });
  it("getBotFriend: 200 -> true, 404 -> false, with the channel token and an encoded id", async () => {
    respond("/v2/bot/profile/U1", 200, { userId: "U1", displayName: "x" });
    expect(await getBotFriend("U1")).toBe(true);
    const [url, init] = call(0);
    expect(url).toBe("https://api.line.me/v2/bot/profile/U1");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    respond("/v2/bot/profile/U2", 404, { message: "Not found" });
    expect(await getBotFriend("U2")).toBe(false);
    respond("/v2/bot/profile/a%2Fb", 404, {});
    expect(await getBotFriend("a/b")).toBe(false);
    expect(call(2)[0]).toBe("https://api.line.me/v2/bot/profile/a%2Fb");
  });
  it("getBotFriend: 500 / network error -> null, logged by error name only", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    respond("/v2/bot/profile/U1", 500, {});
    expect(await getBotFriend("U1")).toBeNull();
    fetchMock.mockRejectedValueOnce(new TypeError('"Bearer tok-secret" is an invalid header value'));
    expect(await getBotFriend("U1")).toBeNull();
    const logged = spy.mock.calls.map((c) => c.map(String).join(" "));
    expect(logged).toContain("[line] profile check failed 500");
    expect(logged).toContain("[line] profile check failed TypeError");
    expect(logged.join(" ")).not.toContain("tok-secret");
    spy.mockRestore();
  });
  it("configured only with token + secret + OA id", () => {
    expect(lineConfigured()).toBe(true);
    delete process.env.LINE_OA_ID;
    expect(lineConfigured()).toBe(false);
    expect(addFriendUrl()).toBeNull();
  });
  it("monthly limit default 290", () => {
    expect(lineMonthlyLimit()).toBe(290);
    process.env.LINE_MONTHLY_LIMIT = "200";
    expect(lineMonthlyLimit()).toBe(200);
  });

  describe("logging", () => {
    it("never logs fetch error messages (token leak)", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      fetchMock.mockRejectedValueOnce(new TypeError('"Bearer tok-secret" is an invalid header value'));
      expect(await pushText("U1", "hi")).toBe("failed");
      expect(spy).toHaveBeenCalled();
      for (const call of spy.mock.calls) {
        expect(call.map(String).join(" ")).not.toContain("tok-secret");
      }
      expect(String(spy.mock.calls[0][0])).toContain("[line] push failed TypeError");
      spy.mockRestore();
    });
    it("logs HTTP failures of GET calls with [line] prefix, without token", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      respond("/v2/bot/message/quota/consumption", 200, { totalUsage: 1 });
      respond("/v2/bot/message/quota", 500, {});
      expect(await getLineUsage()).toBeNull();
      const logged = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(logged).toContain("[line] GET /v2/bot/message/quota failed 500");
      expect(logged.join(" ")).not.toContain("tok");
      spy.mockRestore();
    });
    it("logs usage/friendship exceptions with [line] prefix and error name", async () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      fetchMock.mockRejectedValueOnce(new TypeError("bearer at-secret"));
      fetchMock.mockRejectedValueOnce(new TypeError("bearer at-secret"));
      expect(await getLineUsage()).toBeNull();
      fetchMock.mockRejectedValueOnce(new TypeError("bearer at-secret"));
      expect(await getFriendFlag("at-secret")).toBeNull();
      const logged = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(logged).toContain("[line] usage failed TypeError");
      expect(logged).toContain("[line] friendship failed TypeError");
      expect(logged.join(" ")).not.toContain("at-secret");
      spy.mockRestore();
    });
  });
});
