import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

/** "ก๊วนสด" tab: jump to the organizer's current live session. */
export default async function Live() {
  const user = await requireUser();
  const { data } = await db().from("sessions").select("id").eq("organizer_id", user.id).eq("status", "live").order("updated_at", { ascending: false }).limit(1);
  redirect(data?.[0] ? `/sessions/${data[0].id}` : "/home");
}
