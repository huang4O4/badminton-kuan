"use client";
import { useEffect, useState } from "react";
import { CourtCard, GamesCard, QueueCard, useNow } from "@/components/court";
import { Lv, thaiDate, timeRange } from "@/components/ui";
import type { SessionInfo, SessionState } from "@/lib/types";

type PublicState = Omit<SessionState, "session"> & { session: Omit<SessionInfo, "id"> };

/** Read-only viewer; polls the public API every 4 s (pauses when the tab is hidden). */
export default function PublicView({ code, initial }: { code: string; initial: PublicState }) {
  const [st, setSt] = useState(initial);
  const [online, setOnline] = useState(true);
  const now = useNow(initial.serverTime);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(`/api/public/${code}`, { cache: "no-store" });
        if (!r.ok) throw new Error();
        const next = (await r.json()) as PublicState;
        if (!stop) {
          setSt(next);
          setOnline(true);
        }
      } catch {
        if (!stop) setOnline(false);
      }
    };
    const t = setInterval(tick, 4000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [code]);
  const s = st.session;
  return (
    <>
      <div className="top" style={{ background: "linear-gradient(135deg,#123d27,#0f7a3d)" }}>
        <p>👀 ดูอย่างเดียว · {online ? "อัปเดตสด" : "ออฟไลน์ กำลังลองใหม่…"}</p>
        <h1>{s.name}</h1>
        <p>{[s.location, `${thaiDate(s.play_date)} ${timeRange(s.start_time, s.end_time)}`].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="wrap" style={{ paddingBottom: 30 }}>
        <div className="card row">
          <b>ค่าใช้จ่าย คนละ {st.perPerson.toLocaleString("th-TH")} บาท</b>
          <span className="mut">{st.headcount} คน</span>
        </div>
        {s.status === "scheduled" && (
          <div className="card">
            <b>ยังไม่เริ่มก๊วน</b>
            <p className="mut">รายชื่อ ({st.players.length} คน)</p>
            {st.players.map((p) => (
              <div className="q" key={p.id}><Lv level={p.level} /><span>{p.nickname}</span></div>
            ))}
          </div>
        )}
        {s.status === "ended" && <div className="card"><b>ก๊วนนี้จบแล้ว</b><p className="mut">เล่นทั้งหมด {st.gamesFinished} เกม</p></div>}
        {s.status === "live" && st.courts.map((c) => <CourtCard key={c.courtNo} court={c} now={now} />)}
        {s.status === "live" && <QueueCard queue={st.queue} now={now} />}
        {s.status === "live" && st.resting.length > 0 && (
          <div className="card">
            <b>พักอยู่</b>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>{st.resting.map((p) => <span className="pill" key={p.id}>{p.nickname}</span>)}</div>
          </div>
        )}
        {s.status !== "scheduled" && <GamesCard players={st.players} />}
      </div>
    </>
  );
}
