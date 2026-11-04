"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StatusPill, thaiDate } from "@/components/ui";
import { api } from "@/lib/client";

type Org = { id: string; line_user_id: string; display_name: string | null; picture_url: string | null; role: string; status: "active" | "suspended"; last_login_at: string | null };
type Req = { id: string; line_user_id: string; display_name: string | null; picture_url: string | null; attempts: number; requested_at: string };
type Ses = { id: string; name: string; play_date: string; status: "scheduled" | "live" | "ended"; share_code: string; organizers: { display_name: string | null } | null };
type Log = { id: number; actor_name: string | null; action: string; target: string | null; created_at: string };

const ACTION_TH: Record<string, string> = {
  login: "เข้าสู่ระบบ",
  login_blocked_suspended: "ถูกบล็อก (ระงับ)",
  organizer_add: "เพิ่มผู้จัด",
  organizer_suspend: "ระงับผู้จัด",
  organizer_activate: "เปิดใช้ผู้จัด",
  organizer_delete: "ลบผู้จัด",
  request_approve: "อนุมัติคำขอ",
  request_dismiss: "ปฏิเสธคำขอ",
  session_create: "สร้างก๊วน",
  session_start: "เริ่มก๊วน",
  session_end: "ปิดก๊วน",
  session_delete: "ลบก๊วน",
  cleanup: "ล้างประวัติเก่า",
};

// Format in Bangkok time by hand so server and browser render the exact same string.
const fmt = (iso: string | null) => {
  if (!iso) return "-";
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${String(d.getUTCFullYear() + 543).slice(2)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};

function Avatar({ url }: { url: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" width={36} height={36} style={{ borderRadius: "50%", flex: "none" }} /> : <div style={{ width: 36, height: 36, borderRadius: "50%", background: "#f0ece2", display: "grid", placeItems: "center", flex: "none" }}>🙂</div>;
}

export default function AdminPanel(props: {
  stats: { organizers: number; sessions: number; live: number; gamesMonth: number; playersMonth: number; dbBytes: number; dbPct: number };
  superLineId: string;
  organizers: Org[];
  requests: Req[];
  sessions: Ses[];
  logs: Log[];
}) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [lineId, setLineId] = useState("");
  const [name, setName] = useState("");
  const { stats } = props;

  async function run(body: Record<string, unknown>, confirmMsg?: string) {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setBusy(true);
    setErr("");
    try {
      await api("/api/admin", "POST", body);
      router.refresh();
      return true;
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const warn = stats.dbPct > 70;
  return (
    <div className="wrap" style={{ paddingBottom: 40 }}>
      {err && <div className="err">{err}</div>}
      <div className="h">ภาพรวม</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
        <div className="stat"><b>{stats.organizers}</b><span className="mut">ผู้จัดก๊วน</span></div>
        <div className="stat"><b>{stats.sessions}</b><span className="mut">ก๊วนทั้งหมด</span></div>
        <div className="stat"><b style={{ color: "#b8322a" }}>{stats.live}</b><span className="mut">กำลังเล่นตอนนี้</span></div>
        <div className="stat"><b>{stats.playersMonth}</b><span className="mut">ผู้เล่นเดือนนี้</span></div>
        <div className="stat" style={{ gridColumn: "span 2" }}><b>{stats.gamesMonth}</b><span className="mut">เกมที่เล่นเดือนนี้</span></div>
      </div>

      <div className="card">
        <div className="row"><b>พื้นที่ฐานข้อมูล</b><span className="mut">{(stats.dbBytes / 1024 / 1024).toFixed(1)} / 500 MB</span></div>
        <div className="bar" style={{ marginTop: 8 }}><div style={{ width: `${Math.min(100, stats.dbPct)}%`, background: warn ? "#b8322a" : undefined }} /></div>
        <p className="mut" style={{ marginTop: 6 }}>{stats.dbPct}% ของโควต้าฟรี {warn && <b style={{ color: "#b8322a" }}>⚠️ ใกล้เต็ม ควรล้างประวัติเก่า</b>}</p>
        <button className="btn sm ghost" style={{ marginTop: 8 }} disabled={busy} onClick={() => run({ type: "cleanup" }, "ลบประวัติเกมที่เก่ากว่า 6 เดือน?")}>🧹 ล้างประวัติเกมเก่ากว่า 6 เดือน</button>
      </div>

      <div className="h">คำขอเข้าใช้ ({props.requests.length})</div>
      <div className="card">
        {props.requests.length === 0 && <p className="mut">ไม่มีคำขอ · ผู้จัดใหม่แค่ login ด้วย LINE แล้วคำขอจะมาที่นี่</p>}
        {props.requests.map((r) => (
          <div className="q" key={r.id}>
            <Avatar url={r.picture_url} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{r.display_name ?? "-"}</b>
              <p className="mut">ขอเมื่อ {fmt(r.requested_at)} · ลอง {r.attempts} ครั้ง</p>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <button className="pill" disabled={busy} onClick={() => run({ type: "approve_request", id: r.id })}>อนุมัติ</button>
              <button className="pill" style={{ background: "#eee", color: "#888" }} disabled={busy} onClick={() => run({ type: "dismiss_request", id: r.id })}>ลบ</button>
            </div>
          </div>
        ))}
      </div>

      <div className="h">ผู้จัดก๊วน</div>
      <div className="card">
        <b>วิธีเพิ่มผู้จัดก๊วน</b>
        <p className="mut" style={{ marginTop: 6 }}>ส่งลิงก์เว็บนี้ให้เขา แล้วให้กด “เข้าสู่ระบบด้วย LINE” ระบบจะส่งคำขอมาที่ “คำขอเข้าใช้” ด้านบน พร้อมชื่อและรูป LINE ของเขา คุณแค่กดอนุมัติ ไม่ต้องหา ID เอง</p>
        <details style={{ marginTop: 8 }}>
          <summary className="mut" style={{ cursor: "pointer" }}>เพิ่มด้วย LINE User ID (ขั้นสูง)</summary>
          <input className="inp" style={{ marginTop: 8 }} placeholder="U1234… (33 ตัวอักษร)" value={lineId} onChange={(e) => setLineId(e.target.value.trim())} />
          <input className="inp" style={{ marginTop: 8 }} placeholder="ชื่อ (ไม่บังคับ)" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn sm ghost" style={{ marginTop: 8 }} disabled={busy || !lineId} onClick={async () => (await run({ type: "add_organizer", line_user_id: lineId, display_name: name })) && (setLineId(""), setName(""))}>＋ เพิ่มผู้จัด</button>
        </details>
      </div>
      <div className="card">
        {props.organizers.map((o) => {
          const isSuper = o.line_user_id === props.superLineId;
          return (
            <div className="q" key={o.id}>
              <Avatar url={o.picture_url} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{o.display_name ?? "(ยังไม่เคยเข้าใช้)"}</b> {isSuper && <span className="pill">super admin</span>}
                {o.status === "suspended" && <span className="pill" style={{ background: "#fde8e8", color: "#b42318" }}>ระงับ</span>}
                <p className="mut" style={{ wordBreak: "break-all" }}>{o.line_user_id}</p>
                <p className="mut">เข้าล่าสุด {fmt(o.last_login_at)}</p>
              </div>
              {!isSuper && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {o.status === "active" ? (
                    <button className="pill" style={{ background: "#fff3c4", color: "#8a6100" }} disabled={busy} onClick={() => run({ type: "suspend", id: o.id })}>ระงับ</button>
                  ) : (
                    <button className="pill" disabled={busy} onClick={() => run({ type: "activate", id: o.id })}>เปิดใช้</button>
                  )}
                  <button className="pill" style={{ background: "#fde8e8", color: "#b42318" }} disabled={busy} onClick={() => run({ type: "delete_organizer", id: o.id }, `ลบ ${o.display_name ?? o.line_user_id}? ก๊วนและรายชื่อผู้เล่นทั้งหมดของเขาจะถูกลบด้วย`)}>ลบ</button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="h">ก๊วนทั้งหมด ({props.sessions.length})</div>
      <div className="card">
        {props.sessions.length === 0 && <p className="mut">ยังไม่มีก๊วน</p>}
        {props.sessions.map((s) => (
          <div className="q" key={s.id}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row"><b>{s.name}</b><StatusPill status={s.status} /></div>
              <p className="mut">{thaiDate(s.play_date)} · {s.organizers?.display_name ?? "-"}</p>
            </div>
            <a className="pill" href={`/s/${s.share_code}`} target="_blank" rel="noreferrer">ดู</a>
            <button className="x" disabled={busy} onClick={() => run({ type: "delete_session", id: s.id }, `ลบก๊วน “${s.name}”?`)}>✕</button>
          </div>
        ))}
      </div>

      <div className="h">ประวัติการใช้งาน (50 รายการล่าสุด)</div>
      <div className="card">
        {props.logs.map((l) => (
          <div className="q" key={l.id} style={{ fontSize: 13 }}>
            <span className="mut" style={{ width: 92, flex: "none" }}>{fmt(l.created_at)}</span>
            <span style={{ flex: 1, minWidth: 0, wordBreak: "break-all" }}><b>{l.actor_name ?? "-"}</b> {ACTION_TH[l.action] ?? l.action}{l.target ? ` · ${l.target.slice(0, 12)}` : ""}</span>
          </div>
        ))}
        {props.logs.length === 0 && <p className="mut">ยังไม่มีประวัติ</p>}
      </div>
    </div>
  );
}
