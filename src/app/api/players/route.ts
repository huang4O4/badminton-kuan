import { apiUser, assertSameOrigin, handleApiError, HttpError } from "@/lib/auth";
import { db } from "@/lib/db";
import { isLevel } from "@/lib/levels";

export async function GET() {
  try {
    const user = await apiUser();
    const { data, error } = await db().from("players").select("id,nickname,level").eq("organizer_id", user.id).order("nickname");
    if (error) throw new Error(error.message);
    return Response.json(data);
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await apiUser();
    const b = await req.json();
    const nickname = String(b.nickname ?? "").trim().slice(0, 40);
    if (!nickname) throw new HttpError(400, "กรุณาใส่ชื่อ");
    if (!isLevel(b.level)) throw new HttpError(400, "กรุณาเลือกระดับ");
    const { data, error } = await db().from("players").insert({ organizer_id: user.id, nickname, level: b.level }).select("id,nickname,level").single();
    if (error) {
      if (error.code === "23505") throw new HttpError(400, "มีชื่อนี้อยู่แล้ว");
      throw new Error(error.message);
    }
    return Response.json(data);
  } catch (e) {
    return handleApiError(e);
  }
}
