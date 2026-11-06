import { assertSameOrigin, handleApiError, HttpError } from "@/lib/auth";
import { endMatchByShareCode, stateByShareCode } from "@/lib/engine";

type Ctx = { params: Promise<{ code: string }> };

/**
 * The only write a share-link viewer can do: end a game that is currently being played, with its winner (A/B).
 * Checks the share code, that the match belongs to that session and is playing (started); the RPC's conditional
 * update makes double taps harmless (the second one just returns the fresh state with ended=false).
 */
export async function POST(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const { code } = await params;
    const b = (await req.json().catch(() => ({}))) as { matchId?: unknown; winner?: unknown };
    if (typeof b.matchId !== "string") throw new HttpError(400, "bad request");
    const { ended } = await endMatchByShareCode(code, b.matchId, b.winner);
    const state = await stateByShareCode(code);
    if (!state) throw new HttpError(404, "ไม่พบก๊วน");
    const { id: _omit, ...session } = state.session;
    void _omit;
    return Response.json({ ended, state: { ...state, session } }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleApiError(e);
  }
}
