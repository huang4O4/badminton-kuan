/** POST /api/sessions/[id] { type: "line_notify" }: super_admin only (403), LINE must be configured (400). */
import { beforeEach, describe, expect, it, vi } from "vitest";

let user: { role: string } = { role: "organizer" };
let sessionStatus = "live";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth", async () => {
  const real = await vi.importActual<typeof import("../src/lib/auth")>("../src/lib/auth");
  return { HttpError: real.HttpError, handleApiError: real.handleApiError, apiUser: async () => user, assertSameOrigin: () => {} };
});
vi.mock("@/lib/engine", () => ({
  getOwnedSession: async () => ({ id: "s1", status: sessionStatus }),
  runCourtAction: async () => false,
  setLineNotify: vi.fn(),
  stateBySessionId: async () => ({}),
}));
vi.mock("@/lib/db", () => ({ audit: vi.fn(), db: vi.fn() }));
vi.mock("@/lib/line-notify", () => ({ lineAdminInfo: async () => null }));

const engine = await import("@/lib/engine");
const { audit } = await import("@/lib/db");
const { POST } = await import("../src/app/api/sessions/[id]/route");

const call = (type: string, on: boolean) =>
  POST(new Request("https://kuan.test/api/sessions/s1", { method: "POST", body: JSON.stringify({ type, on }) }), { params: Promise.resolve({ id: "s1" }) });

beforeEach(() => {
  vi.clearAllMocks();
  sessionStatus = "live";
  process.env.LINE_MESSAGING_TOKEN = "tok";
  process.env.LINE_MESSAGING_SECRET = "sec";
  process.env.LINE_OA_ID = "@603hlyhr";
});

describe("line_notify toggle route", () => {
  it("non-super-admin organizer POST line_notify -> 403 and nothing changes", async () => {
    user = { role: "organizer" };
    expect((await call("line_notify", true)).status).toBe(403);
    expect(engine.setLineNotify).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("super admin with LINE not configured -> 400", async () => {
    user = { role: "super_admin" };
    delete process.env.LINE_OA_ID;
    expect((await call("line_notify", true)).status).toBe(400);
    expect(engine.setLineNotify).not.toHaveBeenCalled();
  });

  it("super admin configured -> 200 and setLineNotify(s1, true)", async () => {
    user = { role: "super_admin" };
    const res = await call("line_notify", true);
    expect(res.status).toBe(200);
    expect(engine.setLineNotify).toHaveBeenCalledWith("s1", true);
    expect(audit).toHaveBeenCalledWith(user, "line_notify", "s1", { on: true });
    expect(await res.json()).toEqual({ lineAdmin: null });
  });

  it("super admin can switch it off", async () => {
    user = { role: "super_admin" };
    expect((await call("line_notify", false)).status).toBe(200);
    expect(engine.setLineNotify).toHaveBeenCalledWith("s1", false);
  });

  it("an ended ก๊วน refuses the toggle (400)", async () => {
    user = { role: "super_admin" };
    sessionStatus = "ended";
    expect((await call("line_notify", true)).status).toBe(400);
    expect(engine.setLineNotify).not.toHaveBeenCalled();
  });
});
