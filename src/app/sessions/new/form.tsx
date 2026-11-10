"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, bangkokToday } from "@/lib/client";
import { CourtNumbersEditor, courtNumbersValid } from "@/components/court-numbers";
import { LevelsEditor } from "@/components/levels-editor";
import { DEFAULT_LEVELS } from "@/lib/levels";

export default function NewSessionForm() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", play_date: bangkokToday(), start_time: "18:00", end_time: "21:00", location: "", total_price: "" });
  const [nums, setNums] = useState(["1", "2", "3"]);
  const [levels, setLevels] = useState(DEFAULT_LEVELS);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!levels.length) return setErr("เพิ่มระดับมืออย่างน้อย 1 ระดับก่อนสร้างก๊วน");
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ id: string }>("/api/sessions", "POST", { ...f, court_numbers: nums, levels, total_price: Number(f.total_price || 0) });
      router.push(`/sessions/${r.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="top"><p><Link href="/home">← กลับ</Link></p><h1>สร้างก๊วนใหม่</h1></div>
      <form className="wrap" onSubmit={submit}>
        {err && <div className="err">{err}</div>}
        <div className="card">
          <label className="f">ชื่อก๊วน</label>
          <input className="inp" required value={f.name} onChange={set("name")} placeholder="เช่น ก๊วนพุธเย็น" />
          <label className="f">สนาม</label>
          <input className="inp" value={f.location} onChange={set("location")} placeholder="เช่น สนามบางนาแบดมินตัน" />
          <label className="f">วันที่</label>
          <input className="inp" type="date" value={f.play_date} onChange={set("play_date")} />
          <div className="row">
            <div style={{ flex: 1 }}><label className="f">เริ่ม</label><input className="inp" type="time" value={f.start_time} onChange={set("start_time")} /></div>
            <div style={{ flex: 1 }}><label className="f">เลิก</label><input className="inp" type="time" value={f.end_time} onChange={set("end_time")} /></div>
          </div>
        </div>
        <div className="card">
          <CourtNumbersEditor value={nums} onChange={setNums} />
        </div>
        <div className="card">
          <LevelsEditor value={levels} onChange={setLevels} />
        </div>
        <div className="card">
          <label className="f" style={{ marginTop: 0 }}>ราคารวม (บาท)</label>
          <input className="inp" inputMode="decimal" value={f.total_price} onChange={set("total_price")} placeholder="ค่าคอร์ท + ค่าลูก รวมทั้งหมด" />
          <p className="mut" style={{ marginTop: 6 }}>ระบบจะหารเท่ากันตามจำนวนคนในก๊วน แก้ไขทีหลังได้</p>
        </div>
        <button className="btn" disabled={busy || !courtNumbersValid(nums)}>{busy ? "กำลังสร้าง…" : "ถัดไป: เพิ่มผู้เล่น"}</button>
      </form>
    </>
  );
}
