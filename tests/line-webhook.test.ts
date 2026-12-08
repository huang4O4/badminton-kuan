import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/line-notify", () => ({ setFriend: vi.fn() }));

import { setFriend } from "../src/lib/line-notify";
import { friendEvents, verifyLineSignature } from "../src/lib/line-webhook";
import { POST } from "../src/app/api/line/webhook/route";

const sign = (b: string) => createHmac("sha256", "sec").update(b).digest("base64");
const req = (b: string, sig: string | null) =>
  new Request("https://kuan.test/api/line/webhook", {
    method: "POST",
    body: b,
    headers: sig ? { "x-line-signature": sig } : {},
  });
const followBody = () => JSON.stringify({ events: [{ type: "follow", source: { type: "user", userId: "U1" } }] });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.LINE_MESSAGING_TOKEN = "tok";
  process.env.LINE_MESSAGING_SECRET = "sec";
  process.env.LINE_OA_ID = "@603hlyhr";
});

describe("line webhook", () => {
  it("verifyLineSignature accepts the right HMAC only", () => {
    const b = '{"events":[]}';
    expect(verifyLineSignature("sec", b, sign(b))).toBe(true);
    expect(verifyLineSignature("sec", b + " ", sign(b))).toBe(false);
    expect(verifyLineSignature("sec", b, null)).toBe(false);
    expect(verifyLineSignature("sec", b, "AAAA")).toBe(false);
  });

  it("friendEvents maps follow/unfollow from users only", () => {
    expect(
      friendEvents({
        events: [
          { type: "follow", source: { type: "user", userId: "U1" } },
          { type: "unfollow", source: { type: "user", userId: "U2" } },
          { type: "message", source: { type: "user", userId: "U3" } },
          { type: "follow", source: { type: "group", groupId: "G" } },
        ],
      }),
    ).toEqual([
      { userId: "U1", friend: true },
      { userId: "U2", friend: false },
    ]);
    expect(friendEvents(null)).toEqual([]);
  });

  it("POST: valid follow -> 200 and setFriend(U1, true)", async () => {
    const b = followBody();
    const res = await POST(req(b, sign(b)));
    expect(res.status).toBe(200);
    expect(setFriend).toHaveBeenCalledWith("U1", true);
  });

  it("POST: verify button (events: []) -> 200 and setFriend not called", async () => {
    const b = JSON.stringify({ events: [] });
    const res = await POST(req(b, sign(b)));
    expect(res.status).toBe(200);
    expect(setFriend).not.toHaveBeenCalled();
  });

  it("POST: bad signature -> 401, nothing stored", async () => {
    const res = await POST(req(followBody(), "AAAA"));
    expect(res.status).toBe(401);
    expect(setFriend).not.toHaveBeenCalled();
  });

  it("POST: DB error still 200", async () => {
    vi.mocked(setFriend).mockRejectedValueOnce(new Error("db"));
    const b = followBody();
    const res = await POST(req(b, sign(b)));
    expect(res.status).toBe(200);
  });

  it("POST: LINE not configured (secret missing) -> 404", async () => {
    delete process.env.LINE_MESSAGING_SECRET;
    const b = followBody();
    const res = await POST(req(b, sign(b)));
    expect(res.status).toBe(404);
    expect(setFriend).not.toHaveBeenCalled();
  });

  it("POST: LINE not configured (OA id missing, secret present) -> 404", async () => {
    delete process.env.LINE_OA_ID;
    const b = followBody();
    const res = await POST(req(b, sign(b)));
    expect(res.status).toBe(404);
  });
});
