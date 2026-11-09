import { assertSameOrigin, getCurrentUser, handleApiError, HttpError } from "@/lib/auth";
import { endMatchByShareCode, stateByShareCode, viewerFor } from "@/lib/engine";
import { getPlayerAccount } from "@/lib/player-auth";

type Ctx = { params: Promise<{ code: string }> };

/**
 * End a game that is currently being played, with its winner (A/B), from the share page.
 * Allowed only for the session's organizer or a logged-in player who is one of the 4 in that game (checked in
 * endMatchByShareCode). The RPC's conditional update makes double taps harmless (second one returns ended=false).
 */
export async function POST(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const { code } = await params;
    const b = (await req.json().catch(() => ({}))) as { matchId?: unknown; winner?: unknown };
    if (typeof b.matchId !== "string") throw new HttpError(400, "bad request");
    const viewer = await viewerFor(code, await getPlayerAccount(), await getCurrentUser());
    if (!viewer.isOrganizer && !viewer.player) throw new HttpError(401, "เข้า LINE ก่อนกดจบเกม");
    const { ended } = await endMatchByShareCode(code, b.matchId, b.winner, viewer);
    const state = await stateByShareCode(code);
    if (!state) throw new HttpError(404, "ไม่พบก๊วน");
    const { id: _omit, ...session } = state.session;
    void _omit;
    return Response.json({ ended, state: { ...state, session } }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleApiError(e);
  }
}
