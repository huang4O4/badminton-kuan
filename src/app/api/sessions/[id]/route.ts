import { apiUser, assertSameOrigin, handleApiError, HttpError } from "@/lib/auth";
import { audit, db } from "@/lib/db";
import * as engine from "@/lib/engine";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const user = await apiUser();
    const { id } = await params;
    const s = await engine.getOwnedSession(user, id);
    return Response.json(await engine.buildState(s), { headers: { "Cache-Control": "no-store" } });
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
    if (s.status === "ended" && !["reopen", "settings"].includes(b.type)) throw new HttpError(400, "ก๊วนนี้จบแล้ว");
    switch (b.type) {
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
      case "fill":
        await engine.fillCourts(id);
        break;
      case "end_match":
        await engine.endMatch(id, String(b.matchId), b.winner);
        break;
      case "set_winner":
        await engine.setWinner(id, String(b.matchId), b.winner);
        break;
      case "rank_reset":
        await engine.resetRank(id);
        break;
      case "deal":
        await engine.dealCourt(id, Number(b.court));
        break;
      case "start_game":
        await engine.startGame(id, String(b.matchId));
        break;
      case "cancel_game":
        await engine.cancelGame(id, String(b.matchId));
        break;
      case "auto_start":
        await engine.setAutoStart(id, Boolean(b.on));
        break;
      case "team_save":
        await engine.saveTeam(id, b.teamId ? String(b.teamId) : null, b.playerIds);
        break;
      case "team_move":
        await engine.moveQueueTeam(id, String(b.teamId), Number(b.dir));
        break;
      case "team_delete":
        await engine.deleteQueueTeam(id, String(b.teamId));
        break;
      case "swap":
        await engine.swapPlayer(id, String(b.matchId), String(b.outPlayerId), String(b.inPlayerId));
        break;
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
        return Response.json({ ...(await engine.stateBySessionId(id)), selfPlayerId });
      }
      case "settings":
        await engine.updateSettings(id, b.patch ?? {});
        break;
      default:
        throw new HttpError(400, "unknown action");
    }
    return Response.json(await engine.stateBySessionId(id));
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
