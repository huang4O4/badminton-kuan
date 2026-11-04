import { Suspense } from "react";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { BottomNav, StatusPill, thaiDate, timeRange } from "@/components/ui";

export default function Home() {
  return (
    <Suspense fallback={<><div className="top"><p>สวัสดี 👋</p><h1>หน้าหลัก</h1></div><BottomNav active="home" /></>}>
      <HomeContent />
    </Suspense>
  );
}

async function HomeContent() {
  const user = await requireUser();
  const { data: sessions } = await db()
    .from("sessions")
    .select("id,name,play_date,start_time,end_time,location,courts,status,session_players(count),matches(count)")
    .eq("organizer_id", user.id)
    .order("play_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(50);
  const list = (sessions ?? []) as unknown as {
    id: string; name: string; play_date: string; start_time: string | null; end_time: string | null; location: string | null; courts: number;
    status: "scheduled" | "live" | "ended"; session_players: { count: number }[]; matches: { count: number }[];
  }[];
  const live = list.find((s) => s.status === "live");
  return (
    <>
      <div className="top">
        <p>สวัสดี 👋</p>
        <h1>{user.display_name ?? "ผู้จัดก๊วน"}</h1>
        {user.role === "super_admin" && <p style={{ marginTop: 6 }}><Link href="/admin" className="pill" style={{ background: "#fff", color: "#0f7a3d" }}>🛡️ Dashboard ผู้ดูแล</Link></p>}
      </div>
      <div className="wrap">
        <Link href="/sessions/new" className="btn" style={{ marginBottom: 16 }}>＋ สร้างก๊วนใหม่</Link>
        <div className="h">ก๊วนของฉัน</div>
        {list.length === 0 && <div className="card mut">ยังไม่มีก๊วน กด “สร้างก๊วนใหม่” เพื่อเริ่ม</div>}
        {list.map((s) => (
          <Link key={s.id} href={`/sessions/${s.id}`} className="card" style={{ display: "block" }}>
            <div className="row"><b>{s.name}</b><StatusPill status={s.status} /></div>
            <p className="mut">{[s.location, `${s.courts} คอร์ท`, `${s.session_players[0]?.count ?? 0} คน`].filter(Boolean).join(" · ")}</p>
            <p className="mut">{thaiDate(s.play_date)} {timeRange(s.start_time, s.end_time)}{s.status === "ended" ? ` · ${s.matches[0]?.count ?? 0} เกม` : ""}</p>
          </Link>
        ))}
      </div>
      <BottomNav active="home" liveHref={live ? `/sessions/${live.id}` : undefined} />
    </>
  );
}
