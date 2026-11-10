"use client";
import { useState } from "react";
import { addLevelError, levelTone, MAX_LEVEL_NAME } from "@/lib/levels";

/** สร้างก๊วนใหม่ · ระดับมือ: ordered weakest → strongest; add at the strong end, remove any (even all, to start over). No renaming. */
export function LevelsEditor({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  function add() {
    const e = addLevelError(value, name);
    if (e) return setErr(e);
    onChange([...value, name.trim()]);
    setName("");
    setErr("");
  }
  return (
    <>
      <div className="row"><b>ระดับมือ</b><span className="mut">{value.length} ระดับ</span></div>
      <p className="mut" style={{ marginTop: 4 }}>เรียงจากอ่อนไปเก่ง ระบบใช้ลำดับนี้จัดคู่ให้สมดุล · ตั้งแล้วแก้ไม่ได้</p>
      <div className="lvl-ends">▲ อ่อนสุด</div>
      <div className="lvl-list">
        {value.map((l, i) => (
          <div className="lvl-row" key={l}>
            <span className="no">{i + 1}</span>
            <span className={`lv ${levelTone(value, l)}`}>{l}</span>
            <span className="pts">ระดับ {i + 1}</span>
            <button type="button" className="del-btn" onClick={() => onChange(value.filter((x) => x !== l))}>ลบ</button>
          </div>
        ))}
      </div>
      <div className="lvl-ends">▼ เก่งสุด</div>
      <div className="lvl-add">
        <input
          className="inp"
          value={name}
          maxLength={MAX_LEVEL_NAME}
          placeholder="ชื่อระดับใหม่ เช่น พญาไก่"
          onChange={(e) => { setName(e.target.value); setErr(""); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
        />
        <button type="button" className="btn" disabled={!name.trim()} onClick={add}>＋ เพิ่ม</button>
      </div>
      {err ? <p className="hint-bad" style={{ marginTop: 6 }}>{err}</p>
        : value.length === 0 ? <p className="hint-bad" style={{ marginTop: 6 }}>ยังไม่มีระดับ · เพิ่มอย่างน้อย 1 ระดับ (ระดับแรก = อ่อนสุด)</p>
        : <p className="mut" style={{ marginTop: 6 }}>ระดับใหม่ต่อท้าย (เก่งสุด) · ลบได้ทั้งหมดเพื่อเรียงใหม่</p>}
    </>
  );
}
