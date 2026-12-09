"use client";
import { useEffect, useState } from "react";
import { Av, thaiDate } from "@/components/ui";
import { api } from "@/lib/client";
import type { PlayerStats } from "@/lib/player-stats";
import { pct } from "@/lib/ranking";

export type RosterPlayer = { id: string; nickname: string; picture_url: string | null; line_user_id: string | null; line_name: string | null; line_friend: boolean | null };

export default function Roster({ initial }: { initial: RosterPlayer[] }) {
  const [list, setList] = useState(initial);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  async function add() {
    setErr("");
    if (!name.trim()) return setErr("ใส่ชื่อ");
    try {
      const p = await api<RosterPlayer>("/api/players", "POST", { nickname: name });
      setList([...list, p].sort((a, b) => a.nickname.localeCompare(b.nickname, "th")));
      setName("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  async function remove(p: RosterPlayer) {
    if (!confirm(`ลบ ${p.nickname} ออกจากรายชื่อ? (ประวัติเกมของคนนี้จะถูกลบด้วย)`)) return;
    await api(`/api/players/${p.id}`, "DELETE").then(() => setList(list.filter((x) => x.id !== p.id))).catch((e) => setErr(e.message));
  }

  const shown = list.filter((p) => p.nickname.toLowerCase().includes(q.toLowerCase()));
  const open = openId ? list.find((p) => p.id === openId) ?? null : null;
  return (
    <div className="wrap">
      {err && <div className="err">{err}</div>}
      <div className="card">
        <b>เพิ่มผู้เล่น</b>
        <input className="inp" placeholder="ชื่อเล่น เช่น บอล" style={{ margin: "10px 0" }} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn sm" style={{ marginTop: 10 }} onClick={add}>บันทึก</button>
      </div>
      <div className="card">
        <input className="inp" placeholder="🔎 ค้นหา" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 6 }} />
        <p className="mut">ระดับมือตั้งแยกในแต่ละก๊วน · แตะชื่อเพื่อดูโปรไฟล์</p>
        {shown.map((p) => (
          <div className="q" key={p.id}>
            <button type="button" className="nm-btn roster-who" onClick={() => setOpenId(p.id)} aria-label={`ดูโปรไฟล์ ${p.nickname}`}>
              <Av name={p.nickname} src={p.picture_url} />
              <span className="nm">{p.nickname}</span>
            </button>
            <button type="button" className="del-btn" aria-label={`ลบ ${p.nickname}`} onClick={() => remove(p)}>ลบ</button>
          </div>
        ))}
        {shown.length === 0 && <p className="mut" style={{ padding: "10px 0" }}>ไม่มีรายชื่อ</p>}
      </div>
      {open && <ProfileSheet key={open.id} p={open} close={() => setOpenId(null)} />}
    </div>
  );
}

/** Saved player's profile: LINE link + record across all of this organizer's ก๊วน (GET /api/players/[id]). */
function ProfileSheet({ p, close }: { p: RosterPlayer; close: () => void }) {
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    api<PlayerStats>(`/api/players/${p.id}`, "GET")
      .then((s) => live && setStats(s))
      .catch((e: Error) => live && setErr(e.message || "โหลดสถิติไม่สำเร็จ"));
    return () => {
      live = false;
    };
  }, [p.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`โปรไฟล์ ${p.nickname}`}>
        <div className="grab" />
        <div className="profile-head">
          <Av name={p.nickname} src={p.picture_url} size="lg" />
          <div className="who">
            <div className="nm">{p.nickname}</div>
            {p.line_user_id ? (
              <div className="mut">LINE: {p.line_name || "—"}{p.line_friend && <> <span className="badge-play">เพื่อน OA</span></>}</div>
            ) : (
              <div className="mut">ยังไม่ผูก LINE</div>
            )}
          </div>
        </div>
        {err ? (
          <div className="err">โหลดสถิติไม่สำเร็จ: {err}</div>
        ) : !stats ? (
          <p className="mut" style={{ textAlign: "center", padding: "14px 0" }}>กำลังโหลดสถิติ…</p>
        ) : (
          <>
            <div className="stats-row five">
              <div className="stat-mini"><div className="k">ก๊วนที่เล่น</div><div className="v">{stats.sessions}</div></div>
              <div className="stat-mini"><div className="k">เกม</div><div className="v">{stats.games}</div></div>
              <div className="stat-mini"><div className="k">ชนะ</div><div className="v">{stats.wins}</div></div>
              <div className="stat-mini"><div className="k">แพ้</div><div className="v">{stats.losses}</div></div>
              <div className="stat-mini hi"><div className="k">อัตราชนะ</div><div className="v">{pct(stats)}</div></div>
            </div>
            <p className="mut">{stats.lastPlayed ? `เล่นล่าสุด ${thaiDate(stats.lastPlayed)}` : "ยังไม่มีเกมที่จบแล้ว"} · รวมทุกก๊วนของคุณ</p>
          </>
        )}
        <button className="btn ghost" style={{ marginTop: 14 }} onClick={close}>ปิด</button>
      </div>
    </div>
  );
}
