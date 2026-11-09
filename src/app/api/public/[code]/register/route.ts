import { assertSameOrigin, getCurrentUser, handleApiError, HttpError } from "@/lib/auth";
import { registerPlayer, viewerFor } from "@/lib/engine";
import { getPlayerAccount } from "@/lib/player-auth";

type Ctx = { params: Promise<{ code: string }> };

/** ลงทะเบียนเล่นก๊วนนี้ (logged-in LINE player): nickname + level into this organizer's roster. Returns the viewer. */
export async function POST(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const { code } = await params;
    const account = await getPlayerAccount();
    if (!account) throw new HttpError(401, "กรุณาเข้า LINE");
    const b = (await req.json().catch(() => ({}))) as { nickname?: unknown; level?: unknown };
    await registerPlayer(code, account, b);
    return Response.json(await viewerFor(code, account, await getCurrentUser()), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleApiError(e);
  }
}
