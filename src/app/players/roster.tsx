"use client";
import { useState } from "react";
import { LevelPicker } from "@/components/level-picker";
import { Lv } from "@/components/ui";
import { api } from "@/lib/client";
import { LEVELS, type Level } from "@/lib/levels";

type P = { id: string; nickname: string; level: Level };

export default function Roster({ initial }: { initial: P[] }) {
  const [list, setList] = useState(initial);
  const [name, setName] = useState("");
  const [level, setLevel] = useState<Level | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  async function add() {
    setErr("");
    if (!name.trim() || !level) return setErr("ใส่ชื่อและเลือกระดับ");
    try {
      const p = await api<P>("/api/players", "POST", { nickname: name, level });
      setList([...list, p].sort((a, b) => a.nickname.localeCompare(b.nickname, "th")));
      setName("");
      setLevel(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  async function changeLevel(p: P) {
    const next = LEVELS[(LEVELS.indexOf(p.level) + 1) % LEVELS.length];
    setList(list.map((x) => (x.id === p.id ? { ...x, level: next } : x)));
    await api(`/api/players/${p.id}`, "PATCH", { level: next }).catch((e) => setErr(e.message));
  }
  async function remove(p: P) {
    if (!confirm(`ลบ ${p.nickname} ออกจากรายชื่อ? (ประวัติเกมของคนนี้จะถูกลบด้วย)`)) return;
    await api(`/api/players/${p.id}`, "DELETE").then(() => setList(list.filter((x) => x.id !== p.id))).catch((e) => setErr(e.message));
  }

  const shown = list.filter((p) => p.nickname.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="wrap">
      {err && <div className="err">{err}</div>}
      <div className="card">
        <b>เพิ่มผู้เล่น</b>
        <input className="inp" placeholder="ชื่อเล่น เช่น บอล" style={{ margin: "10px 0" }} value={name} onChange={(e) => setName(e.target.value)} />
        <LevelPicker value={level} onChange={setLevel} />
        <button className="btn sm" style={{ marginTop: 10 }} onClick={add}>บันทึก</button>
      </div>
      <div className="card">
        <input className="inp" placeholder="🔎 ค้นหา" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 6 }} />
        <p className="mut">แตะป้ายระดับเพื่อเปลี่ยนระดับ</p>
        {shown.map((p) => (
          <div className="q" key={p.id}>
            <button onClick={() => changeLevel(p)} style={{ background: "none", border: 0 }}><Lv level={p.level} /></button>
            <span style={{ flex: 1 }}>{p.nickname}</span>
            <button className="x" onClick={() => remove(p)}>✕</button>
          </div>
        ))}
        {shown.length === 0 && <p className="mut" style={{ padding: "10px 0" }}>ไม่มีรายชื่อ</p>}
      </div>
    </div>
  );
}
