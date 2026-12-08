import { assertSameOrigin, getCurrentUser, handleApiError, HttpError } from "@/lib/auth";
import { startMatchByShareCode, stateByShareCode, viewerFor } from "@/lib/engine";
import { getPlayerAccount } from "@/lib/player-auth";

type Ctx = { params: Promise<{ code: string }> };

/**
 * ▶ เริ่มเกม on a รอเริ่ม court from the share page. Allowed only for the session's organizer or a logged-in player
 * who is one of the 4 in that game (checked in startMatchByShareCode). A second tap, or one after someone else
 * already started it, returns started=false; still refused (409) while one of the 4 plays on another court.
 */
export async function POST(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const { code } = await params;
    const b = (await req.json().catch(() => ({}))) as { matchId?: unknown };
    if (typeof b.matchId !== "string") throw new HttpError(400, "bad request");
    const viewer = await viewerFor(code, await getPlayerAccount(), await getCurrentUser());
    if (!viewer.isOrganizer && !viewer.player) throw new HttpError(401, "เข้า LINE ก่อนกดเริ่มเกม");
    const { started } = await startMatchByShareCode(code, b.matchId, viewer);
    const state = await stateByShareCode(code);
    if (!state) throw new HttpError(404, "ไม่พบก๊วน");
    const { id: _omit, ...session } = state.session;
    void _omit;
    return Response.json({ started, state: { ...state, session } }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleApiError(e);
  }
}
