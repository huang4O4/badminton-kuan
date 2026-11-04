import { apiUser, assertSameOrigin, handleApiError, HttpError } from "@/lib/auth";
import { audit, db } from "@/lib/db";
import { env } from "@/lib/env";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await apiUser({ superAdmin: true });
    const b = await req.json();
    const guardSelf = async (id: string) => {
      const { data } = await db().from("organizers").select("line_user_id,display_name").eq("id", id).maybeSingle();
      if (!data) throw new HttpError(404, "ไม่พบผู้จัด");
      if (data.line_user_id === env.superAdminLineId) throw new HttpError(400, "แก้ไข super admin ไม่ได้");
      return data;
    };
    switch (b.type) {
      case "add_organizer": {
        const lineId = String(b.line_user_id ?? "").trim();
        if (!/^U[0-9a-f]{32}$/.test(lineId)) throw new HttpError(400, "LINE user ID ต้องขึ้นต้นด้วย U ตามด้วย 32 ตัวอักษร");
        const { error } = await db()
          .from("organizers")
          .upsert({ line_user_id: lineId, display_name: b.display_name ? String(b.display_name).slice(0, 60) : null, role: "organizer", status: "active" }, { onConflict: "line_user_id" });
        if (error) throw new Error(error.message);
        await db().from("access_requests").delete().eq("line_user_id", lineId);
        await audit(user, "organizer_add", lineId, { name: b.display_name ?? null });
        break;
      }
      case "approve_request": {
        const { data: r } = await db().from("access_requests").select("*").eq("id", String(b.id)).maybeSingle();
        if (!r) throw new HttpError(404, "ไม่พบคำขอ");
        const { error } = await db()
          .from("organizers")
          .upsert({ line_user_id: r.line_user_id, display_name: r.display_name, picture_url: r.picture_url, role: "organizer", status: "active" }, { onConflict: "line_user_id" });
        if (error) throw new Error(error.message);
        await db().from("access_requests").delete().eq("id", r.id);
        await audit(user, "request_approve", r.line_user_id, { name: r.display_name });
        break;
      }
      case "dismiss_request":
        await db().from("access_requests").delete().eq("id", String(b.id));
        await audit(user, "request_dismiss", String(b.id));
        break;
      case "suspend":
      case "activate": {
        const o = await guardSelf(String(b.id));
        await db().from("organizers").update({ status: b.type === "suspend" ? "suspended" : "active" }).eq("id", String(b.id));
        await audit(user, `organizer_${b.type}`, o.line_user_id, { name: o.display_name });
        break;
      }
      case "delete_organizer": {
        const o = await guardSelf(String(b.id));
        await db().from("organizers").delete().eq("id", String(b.id)); // cascades to their players/sessions
        await audit(user, "organizer_delete", o.line_user_id, { name: o.display_name });
        break;
      }
      case "delete_session": {
        const { data: s } = await db().from("sessions").select("name").eq("id", String(b.id)).maybeSingle();
        await db().from("sessions").delete().eq("id", String(b.id));
        await audit(user, "session_delete", String(b.id), { name: s?.name ?? null, by: "admin" });
        break;
      }
      case "cleanup": {
        const { data, error } = await db().rpc("cleanup_old_history");
        if (error) throw new Error(error.message);
        await audit(user, "cleanup", undefined, data);
        break;
      }
      default:
        throw new HttpError(400, "unknown action");
    }
    return Response.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
