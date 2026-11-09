import { assertSameOrigin, handleApiError, HttpError } from "@/lib/auth";
import { setOwnReady, stateByShareCode, viewerFor } from "@/lib/engine";
import { getPlayerAccount } from "@/lib/player-auth";

type Ctx = { params: Promise<{ code: string }> };

/** พร้อม / ไม่พร้อม for the logged-in player themself (kuan_player cookie). No player id is taken from the body. */
export async function POST(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const { code } = await params;
    const b = (await req.json().catch(() => ({}))) as { ready?: unknown };
    if (typeof b.ready !== "boolean") throw new HttpError(400, "bad request");
    const account = await getPlayerAccount();
    if (!account) throw new HttpError(401, "กรุณาเข้า LINE");
    await setOwnReady(code, await viewerFor(code, account, null), b.ready);
    const state = await stateByShareCode(code);
    if (!state) throw new HttpError(404, "ไม่พบก๊วน");
    const { id: _omit, ...session } = state.session;
    void _omit;
    return Response.json({ state: { ...state, session } }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleApiError(e);
  }
}
