import { apiUser, assertSameOrigin, handleApiError, HttpError } from "@/lib/auth";
import { db } from "@/lib/db";
import { playerStats } from "@/lib/player-stats";

type Ctx = { params: Promise<{ id: string }> };

/** Profile sheet on the ผู้เล่น page: this saved player's record across the organizer's ก๊วน (404 if not theirs). */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    const user = await apiUser();
    const { id } = await params;
    return Response.json(await playerStats(user.id, id), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const user = await apiUser();
    const { id } = await params;
    const b = await req.json();
    const patch: Record<string, string> = {};
    if (b.nickname !== undefined) {
      const n = String(b.nickname).trim().slice(0, 40);
      if (!n) throw new HttpError(400, "กรุณาใส่ชื่อ");
      patch.nickname = n;
    }
    const { error } = await db().from("players").update(patch).eq("id", id).eq("organizer_id", user.id);
    if (error) throw new Error(error.message);
    return Response.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const user = await apiUser();
    const { id } = await params;
    const { error } = await db().from("players").delete().eq("id", id).eq("organizer_id", user.id);
    if (error) throw new Error(error.message);
    return Response.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
