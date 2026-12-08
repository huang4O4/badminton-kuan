import { apiUser, assertSameOrigin, handleApiError, HttpError, type Organizer } from "@/lib/auth";
import { audit, db } from "@/lib/db";
import * as engine from "@/lib/engine";
import { lineConfigured } from "@/lib/line-push";
import { lineAdminInfo } from "@/lib/line-notify";
import { lineToggleError } from "@/lib/line-rules";
import type { SessionState } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

/** Organizer responses carry the super_admin LINE panel numbers (null for everyone else). */
const withLine = async (user: Organizer, id: string, st: SessionState) => ({ ...st, lineAdmin: await lineAdminInfo(user, id) });

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const user = await apiUser();
    const { id } = await params;
    const s = await engine.getOwnedSession(user, id);
    return Response.json(await withLine(user, id, await engine.buildState(s)), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const user = await apiUser();
    const { id } = await params;
    const s = await engine.getOwnedSession(user, id);
    const b = await req.json();
    if (s.status === "ended" && !["reopen", "settings", "helper"].includes(b.type)) throw new HttpError(400, "ก๊วนนี้จบแล้ว");
    if (await engine.runCourtAction(id, b)) return Response.json(await withLine(user, id, await engine.stateBySessionId(id)));
    switch (b.type) {
      case "helper":
        await engine.setHelper(id, String(b.spId), Boolean(b.on));
        break;
      case "start":
        await engine.startSession(id);
        await audit(user, "session_start", id);
        break;
      case "end_session":
        await engine.endSession(id);
        await audit(user, "session_end", id);
        break;
      case "reopen":
        if (s.status !== "ended") throw new HttpError(400, "ก๊วนนี้ยังไม่จบ");
        await engine.reopenSession(id, { play_date: b.play_date, start_time: b.start_time, end_time: b.end_time });
        break;
      case "rank_reset":
        await engine.resetRank(id);
        break;
      case "auto_start":
        await engine.setAutoStart(id, Boolean(b.on));
        break;
      case "line_notify": {
        const err = lineToggleError(user.role, lineConfigured());
        if (err) throw new HttpError(err.status, err.message);
        await engine.setLineNotify(id, Boolean(b.on));
        await audit(user, "line_notify", id, { on: Boolean(b.on) });
        break;
      }
      case "rest":
        await engine.setResting(id, String(b.spId), Boolean(b.resting));
        break;
      case "level":
        await engine.setLevel(id, String(b.spId), String(b.level));
        break;
      case "remove":
        await engine.removeFromSession(id, String(b.spId));
        break;
      case "rejoin":
        await engine.rejoin(id, String(b.spId));
        break;
      case "add":
        await engine.addToSession(user, id, { playerIds: b.playerIds, nickname: b.nickname, level: b.level });
        break;
      case "add_self": {
        const selfPlayerId = await engine.addSelf(user, id, { nickname: b.nickname, level: b.level });
        return Response.json({ ...(await withLine(user, id, await engine.stateBySessionId(id))), selfPlayerId });
      }
      case "settings":
        await engine.updateSettings(id, b.patch ?? {});
        break;
      default:
        throw new HttpError(400, "unknown action");
    }
    return Response.json(await withLine(user, id, await engine.stateBySessionId(id)));
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const user = await apiUser();
    const { id } = await params;
    const s = await engine.getOwnedSession(user, id);
    await db().from("sessions").delete().eq("id", id);
    await audit(user, "session_delete", id, { name: s.name });
    return Response.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
