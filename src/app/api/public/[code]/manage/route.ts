import { assertSameOrigin, handleApiError, HttpError } from "@/lib/auth";
import { buildState, helperSession, runCourtAction } from "@/lib/engine";
import { isHelperAction } from "@/lib/helper";
import { getPlayerAccount } from "@/lib/player-auth";

type Ctx = { params: Promise<{ code: string }> };

/** 🛠 ผู้ช่วย page state. The session id is not exposed (this page talks to the API by share code). */
async function helperState(s: Record<string, unknown>) {
  const st = await buildState(s);
  return { ...st, session: { ...st.session, id: "" } };
}

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const { code } = await params;
    const s = await helperSession(code, await getPlayerAccount());
    return Response.json(await helperState(s), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Court actions only (HELPER_ACTIONS); helper rights re-checked on every request. */
export async function POST(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const { code } = await params;
    const s = await helperSession(code, await getPlayerAccount());
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!isHelperAction(b.type)) throw new HttpError(403, "ผู้ช่วยทำรายการนี้ไม่ได้");
    if (s.status === "ended") throw new HttpError(400, "ก๊วนนี้จบแล้ว");
    await runCourtAction(s.id as string, b);
    const fresh = await helperSession(code, await getPlayerAccount());
    return Response.json(await helperState(fresh), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleApiError(e);
  }
}
