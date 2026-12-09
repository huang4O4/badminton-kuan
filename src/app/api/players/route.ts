import { apiUser, assertSameOrigin, handleApiError, HttpError } from "@/lib/auth";
import { db } from "@/lib/db";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await apiUser();
    const b = await req.json();
    const nickname = String(b.nickname ?? "").trim().slice(0, 40);
    if (!nickname) throw new HttpError(400, "กรุณาใส่ชื่อ");
    // ระดับมือ is per ก๊วน now: set when the player is added to a ก๊วน, not on the saved roster
    const { data, error } = await db().from("players").insert({ organizer_id: user.id, nickname }).select("id,nickname,picture_url,line_user_id,line_name,line_friend").single();
    if (error) {
      if (error.code === "23505") throw new HttpError(400, "มีชื่อนี้อยู่แล้ว");
      throw new Error(error.message);
    }
    return Response.json(data);
  } catch (e) {
    return handleApiError(e);
  }
}
