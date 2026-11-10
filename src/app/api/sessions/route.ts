import { apiUser, assertSameOrigin, handleApiError, HttpError } from "@/lib/auth";
import { audit, db } from "@/lib/db";
import { parseCourtNumbers } from "@/lib/courts";
import { parseLevels } from "@/lib/levels";
import { newShareCode } from "@/lib/engine";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await apiUser();
    const b = await req.json();
    const name = String(b.name ?? "").trim().slice(0, 80);
    if (!name) throw new HttpError(400, "กรุณาใส่ชื่อก๊วน");
    const nums = parseCourtNumbers(b.court_numbers ?? [1, 2, 3]);
    if (!nums.ok) throw new HttpError(400, nums.error);
    const courts = nums.numbers.length;
    const levels = parseLevels(b.levels); // ระดับมือ: set once here, never edited afterwards
    if (!levels.ok) throw new HttpError(400, levels.error);
    const total = Number(b.total_price ?? 0);
    if (!(total >= 0 && total < 1_000_000)) throw new HttpError(400, "ราคาไม่ถูกต้อง");
    const { count } = await db().from("sessions").select("id", { count: "exact", head: true }).eq("organizer_id", user.id);
    if ((count ?? 0) >= 500) throw new HttpError(400, "จำนวนก๊วนเต็ม กรุณาลบก๊วนเก่า");
    const { data, error } = await db()
      .from("sessions")
      .insert({
        organizer_id: user.id,
        name,
        play_date: b.play_date || undefined,
        start_time: b.start_time || null,
        end_time: b.end_time || null,
        location: b.location ? String(b.location).slice(0, 120) : null,
        courts,
        court_numbers: nums.numbers,
        levels: levels.levels,
        total_price: total,
        share_code: newShareCode(),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    await audit(user, "session_create", data.id, { name });
    return Response.json({ id: data.id });
  } catch (e) {
    return handleApiError(e);
  }
}
