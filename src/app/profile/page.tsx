import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Av, Lv, thaiDate } from "@/components/ui";
import { profileGangs, viewerFor } from "@/lib/engine";
import { getPlayerAccount } from "@/lib/player-auth";
import { SHARE_CODE_RE } from "@/lib/player-flow";
import { pct } from "@/lib/ranking";
import type { FinishedGame } from "@/lib/types";

export const metadata: Metadata = { title: "โปรไฟล์ · ก๊วนจอนนี่", robots: { index: false } };

type P = { searchParams: Promise<{ from?: string }> };

export default function ProfilePage({ searchParams }: P) {
  return (
    <Suspense fallback={<div className="top"><h1>โปรไฟล์</h1></div>}>
      <ProfileContent searchParams={searchParams} />
    </Suspense>
  );
}

const STATUS = { scheduled: "ยังไม่เริ่ม", live: "กำลังเล่น", ended: "จบแล้ว" } as const;
const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" }) : "");
const names = (ps: { nickname: string }[]) => ps.map((p) => p.nickname).join(" · ");

function Recent({ g, me }: { g: FinishedGame; me: string }) {
  const myTeam = g.teamA.some((p) => p.playerId === me) ? "A" : "B";
  const mates = (myTeam === "A" ? g.teamA : g.teamB).filter((p) => p.playerId !== me);
  const opp = myTeam === "A" ? g.teamB : g.teamA;
  const won = g.winner === myTeam;
  return (
    <div className="ri">
      <span className={won ? "w" : "l"}>{won ? "ชนะ" : "แพ้"}</span> กับ {names(mates)} · {won ? "แพ้" : "ชนะ"} {names(opp)} <span className="mut">· คอร์ท {g.courtNo} · {hhmm(g.endedAt)}</span>
    </div>
  );
}

async function ProfileContent({ searchParams }: P) {
  const from = (await searchParams).from;
  const code = from && SHARE_CODE_RE.test(from) ? from : null;
  const account = await getPlayerAccount();
  const back = code ? <Link href={`/s/${code}`} style={{ color: "inherit" }}>← กลับไปคิว</Link> : null;
  if (!account) {
    return (
      <>
        <div className="top"><p>{back}</p><h1>โปรไฟล์</h1></div>
        <div className="wrap"><div className="card"><b>ยังไม่ได้เข้า LINE</b><p className="mut">เปิดลิงก์ก๊วนแล้วกด «เข้า LINE»</p></div></div>
      </>
    );
  }
  const [gangs, viewer] = await Promise.all([profileGangs(account.lineId), code ? viewerFor(code, account, null) : Promise.resolve(null)]);
  const name = viewer?.player?.nickname ?? account.name ?? "ผู้เล่น";
  return (
    <>
      <div className="top"><p>{back}</p><h1>โปรไฟล์</h1></div>
      <div className="wrap" style={{ paddingBottom: 30 }}>
        <div className="profile-head">
          <Av name={name} src={account.picture} size="lg" />
          <div className="who">
            <div className="nm">{name}</div>
            <div className="mut">จาก LINE{viewer?.player ? " · ลงทะเบียนในก๊วนนี้แล้ว" : ""}</div>
            {viewer?.player?.level && <div style={{ marginTop: 6 }}><Lv level={viewer.player.level} /></div>}
          </div>
        </div>
        {gangs.length === 0 && <div className="card"><p className="mut">ยังไม่มีเกมในก๊วนไหน · ผู้จัดจะเพิ่มคุณเข้าคิวหลังลงทะเบียน</p></div>}
        {gangs.map((g) => (
          <div className="gang-card" key={g.sessionId} style={g.status === "ended" ? { opacity: 0.85 } : undefined}>
            <div className="row" style={{ marginBottom: 4 }}>
              <div>
                <div className="gtitle">{g.name}</div>
                <p className="mut">{thaiDate(g.playDate)} · {STATUS[g.status]}</p>
              </div>
              {g.rank?.rank && <span className="pill" style={{ background: "#fef9c3", borderColor: "#f59e0b" }}>อันดับ {g.rank.rank}</span>}
            </div>
            <div className="stats-row">
              <div className="stat-mini hi"><div className="k">อันดับ</div><div className="v">{g.rank?.rank ? `#${g.rank.rank}` : "—"}</div></div>
              <div className="stat-mini"><div className="k">ชนะ</div><div className="v">{g.rank?.wins ?? 0}</div></div>
              <div className="stat-mini"><div className="k">แพ้</div><div className="v">{g.rank?.losses ?? 0}</div></div>
              <div className="stat-mini hi"><div className="k">อัตราชนะ</div><div className="v">{g.rank ? pct(g.rank) : "–"}</div></div>
            </div>
            <p className="mut">แมททั้งหมด {g.rank?.matches ?? 0} · นับหลังรีเซ็ตแรงค์ (ถ้ามี)</p>
            {g.recent.length > 0 && (
              <>
                <div className="h" style={{ margin: "14px 0 8px -14px" }}>เกมล่าสุด</div>
                <div className="recent">{g.recent.map((x) => <Recent key={x.id} g={x} me={g.me} />)}</div>
              </>
            )}
          </div>
        ))}
        <p className="hint">รูปและชื่อแสดงจาก LINE อัปเดตตอนล็อกอิน · ไม่เก็บไฟล์รูปในระบบ · ผู้จัดแก้ระดับมือได้</p>
        <form method="post" action="/api/player/logout">
          {code && <input type="hidden" name="from" value={code} />}
          <button className="btn ghost" style={{ marginTop: 8 }}>ออกจากระบบ</button>
        </form>
      </div>
    </>
  );
}
