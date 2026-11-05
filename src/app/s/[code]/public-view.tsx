"use client";
import { baht } from "@/components/ui";
import { useEffect, useState } from "react";
import { ConfirmEnd, CourtCard, GamesCard, QueueCard, useNow, WaitingBox } from "@/components/court";
import { Lv, thaiDate, timeRange } from "@/components/ui";
import Splash from "@/components/splash";
import type { SessionInfo, SessionState } from "@/lib/types";

type PublicState = Omit<SessionState, "session"> & { session: Omit<SessionInfo, "id"> };

/** Read-only viewer; polls the public API every 4 s (pauses when the tab is hidden). */
export default function PublicView({ code, initial }: { code: string; initial: PublicState }) {
  const [st, setSt] = useState(initial);
  const [online, setOnline] = useState(true);
  const now = useNow(initial.serverTime);
  const [endCourt, setEndCourt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  async function endGame(matchId: string) {
    setBusy(true);
    try {
      const r = await fetch(`/api/public/${code}/end`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ matchId }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error ?? "เกิดข้อผิดพลาด");
      setSt(data.state as PublicState);
      setToast(data.ended ? "จบเกมแล้ว คู่ถัดไปเข้าคอร์ท" : "เกมนี้จบไปแล้ว");
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
      setTimeout(() => setToast(""), 2500);
    }
  }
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
      <Splash code={code} />
      <div className="top">
        <p>👀 ดูอย่างเดียว · กดจบเกมได้ · {online ? "อัปเดตสด" : "ออฟไลน์ กำลังลองใหม่…"}</p>
        <h1>{s.name}</h1>
        <p>{[s.location, `${thaiDate(s.play_date)} ${timeRange(s.start_time, s.end_time)}`].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="wrap" style={{ paddingBottom: 30 }}>
        <div className="card row">
          <b>ค่าใช้จ่าย คนละ {baht(st.perPerson)} บาท</b>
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
        {s.status === "live" &&
          st.courts.map((c) => (
            <CourtCard key={c.courtNo} court={c} emptyText="คอร์ทว่าง · รอผู้จัดจัดคู่" waitingBox={<WaitingBox court={c} />}>
              {c.match && !c.match.started && (
                <p className="mut" style={{ marginTop: 8 }}>
                  {c.match.busy.length
                    ? `⏳ รอ ${c.match.busy.map((b) => st.players.find((p) => p.playerId === b.playerId)?.nickname ?? "?").join(", ")} เล่นจบก่อนเริ่มเกม`
                    : "รอผู้จัดกดเริ่มเกม"}
                </p>
              )}
              {c.match?.started && (
                <button className="btn red" style={{ marginTop: 12 }} disabled={busy} onClick={() => setEndCourt(c.courtNo)}>จบเกม</button>
              )}
            </CourtCard>
          ))}
        {s.status === "live" && <QueueCard queue={st.queue} nextAuto={st.nextAuto} now={now} />}
        {s.status === "live" && st.resting.length > 0 && (
          <div className="card">
            <b>พักอยู่</b>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>{st.resting.map((p) => <span className="pill" key={p.id}>{p.nickname}</span>)}</div>
          </div>
        )}
        {s.status !== "scheduled" && <GamesCard players={st.players} />}
      </div>
      {endCourt !== null && st.courts[endCourt - 1]?.match?.started && (
        <ConfirmEnd
          court={st.courts[endCourt - 1]}
          nextAuto={st.nextAuto}
          players={st.players}
          busy={busy}
          onCancel={() => setEndCourt(null)}
          onConfirm={() => {
            const m = st.courts[endCourt - 1].match!;
            setEndCourt(null);
            endGame(m.id);
          }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
