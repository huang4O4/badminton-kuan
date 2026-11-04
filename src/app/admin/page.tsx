import { Suspense } from "react";
import Link from "next/link";
import { requireSuperAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import AdminPanel from "./admin-panel";

const QUOTA = 500 * 1024 * 1024;

function bangkokMonthStartIso() {
  const ym = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit" }).format(new Date());
  return new Date(`${ym}-01T00:00:00+07:00`).toISOString();
}

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminFallback />}>
      <AdminContent />
    </Suspense>
  );
}

function AdminFallback() {
  return (
    <div className="top">
      <p><Link href="/home">← หน้าหลัก</Link></p>
      <h1>🛡️ Dashboard ผู้ดูแล</h1>
    </div>
  );
}

async function AdminContent() {
  const me = await requireSuperAdmin();
  const monthStart = bangkokMonthStartIso();
  const c = (t: string) => db().from(t).select("*", { count: "exact", head: true });
  const [orgs, sessionsCount, liveCount, gamesMonth, monthPlayers, size, organizers, requests, sessions, logs] = await Promise.all([
    c("organizers"),
    c("sessions"),
    c("sessions").eq("status", "live"),
    c("matches").eq("status", "finished").gte("ended_at", monthStart),
    db().from("session_players").select("player_id").gte("created_at", monthStart).limit(5000),
    db().rpc("db_size_bytes"),
    db().from("organizers").select("id,line_user_id,display_name,picture_url,role,status,last_login_at,created_at").order("created_at"),
    db().from("access_requests").select("*").order("requested_at", { ascending: false }),
    db().from("sessions").select("id,name,play_date,status,share_code,organizer_id,organizers(display_name)").order("play_date", { ascending: false }).limit(100),
    db().from("audit_logs").select("id,actor_name,action,target,detail,created_at").order("created_at", { ascending: false }).limit(50),
  ]);
  const bytes = Number(size.data ?? 0);
  const stats = {
    organizers: orgs.count ?? 0,
    sessions: sessionsCount.count ?? 0,
    live: liveCount.count ?? 0,
    gamesMonth: gamesMonth.count ?? 0,
    playersMonth: new Set((monthPlayers.data ?? []).map((r) => r.player_id)).size,
    dbBytes: bytes,
    dbPct: Math.round((bytes / QUOTA) * 1000) / 10,
  };
  return (
    <>
      <div className="top">
        <p><Link href="/home">← หน้าหลัก</Link></p>
        <h1>🛡️ Dashboard ผู้ดูแล</h1>
        <p>{me.display_name}</p>
      </div>
      <AdminPanel
        stats={stats}
        superLineId={env.superAdminLineId}
        organizers={(organizers.data ?? []) as never}
        requests={(requests.data ?? []) as never}
        sessions={(sessions.data ?? []) as never}
        logs={(logs.data ?? []) as never}
      />
    </>
  );
}
