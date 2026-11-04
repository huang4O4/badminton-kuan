"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CourtCard, GamesCard, QueueCard, useNow } from "@/components/court";
import { LevelPicker } from "@/components/level-picker";
import { BottomNav, Lv, thaiDate, timeRange } from "@/components/ui";
import { api } from "@/lib/client";
import { LEVELS, type Level } from "@/lib/levels";
import type { SessionPlayerView, SessionState } from "@/lib/types";

type Saved = { id: string; nickname: string; level: Level };

export default function SessionApp({ initial }: { initial: SessionState }) {
  const router = useRouter();
  const [st, setSt] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [sheet, setSheet] = useState<null | "saved" | "settings" | "players" | { swap: { matchId: string; out: SessionPlayerView } }>(null);
  const now = useNow(initial.serverTime);
  const s = st.session;
  const sid = s.id;

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 2500);
  };

  const act = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      try {
        setSt(await api<SessionState>(`/api/sessions/${sid}`, "POST", body));
        return true;
      } catch (e) {
        flash((e as Error).message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [sid],
  );

  // light polling so a second device stays in sync
  useEffect(() => {
    if (s.status !== "live") return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      try {
        setSt(await api<SessionState>(`/api/sessions/${sid}`, "GET"));
      } catch {}
    }, 15000);
    return () => clearInterval(t);
  }, [sid, s.status]);

  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/s/${s.share_code}` : `/s/${s.share_code}`;
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: s.name, text: `ดูคอร์ทและคิว ${s.name}`, url: shareUrl });
      else {
        await navigator.clipboard.writeText(shareUrl);
        flash("คัดลอกลิงก์แล้ว");
      }
    } catch {}
  }

  const cycleLevel = (p: SessionPlayerView) => act({ type: "level", spId: p.id, level: LEVELS[(LEVELS.indexOf(p.level) + 1) % LEVELS.length] });
  const active = st.players.filter((p) => p.status !== "left");

  return (
    <>
      <div className="top" style={{ paddingBottom: 14 }}>
        <div className="row">
          <div style={{ minWidth: 0 }}>
            <p><Link href="/home">←</Link> {s.status === "live" ? `🔴 กำลังเล่น · ${active.length} คน` : s.status === "ended" ? "จบแล้ว" : "ตั้งค่าก๊วน"}</p>
            <h1>{s.name}</h1>
            <p>{[s.location, `${thaiDate(s.play_date)} ${timeRange(s.start_time, s.end_time)}`].filter(Boolean).join(" · ")}</p>
          </div>
          <button className="pill" style={{ background: "#fff", padding: "8px 12px" }} onClick={share}>🔗 แชร์ลิงก์</button>
        </div>
      </div>

      <div className="wrap" style={{ paddingTop: 10 }}>
        <div className="card row" onClick={() => setSheet("settings")} style={{ cursor: "pointer" }}>
          <div>
            <b>ค่าใช้จ่าย คนละ {st.perPerson.toLocaleString("th-TH")} บาท</b>
            <p className="mut">ราคารวม {Number(s.total_price).toLocaleString("th-TH")} ÷ {st.headcount} คน · {s.courts} คอร์ท</p>
          </div>
          <span className="pill">แก้ไข ✎</span>
        </div>

        {s.status === "scheduled" && <Setup st={st} act={act} busy={busy} openSaved={() => setSheet("saved")} cycleLevel={cycleLevel} />}

        {s.status !== "scheduled" && (
          <>
            {s.status === "live" &&
              st.courts.map((c) => (
                <CourtCard key={c.courtNo} court={c} now={now} onTap={c.match ? (p) => setSheet({ swap: { matchId: c.match!.id, out: p } }) : undefined}>
                  {c.match && (
                    <>
                      <button className="btn red" style={{ marginTop: 10, height: 50 }} disabled={busy} onClick={() => act({ type: "end_match", matchId: c.match!.id })}>จบเกม</button>
                      <div className="row" style={{ marginTop: 8 }}>
                        <button className="btn sm ghost" style={{ flex: 1 }} disabled={busy} onClick={() => act({ type: "reroll", matchId: c.match!.id })}>🔀 สุ่มทีมใหม่</button>
                        <span className="mut" style={{ flex: "none", whiteSpace: "nowrap" }}>แตะชื่อเพื่อสลับคน</span>
                      </div>
                    </>
                  )}
                  {!c.match && st.queue.length >= 4 && (
                    <button className="btn sm" style={{ marginTop: 8 }} disabled={busy} onClick={() => act({ type: "fill" })}>จัดคนลงคอร์ท</button>
                  )}
                </CourtCard>
              ))}

            <QueueCard
              queue={st.queue}
              now={now}
              action={(p) => (
                <button className="pill" style={{ background: "#fff3c4", color: "#8a6100" }} disabled={busy} onClick={() => act({ type: "rest", spId: p.id, resting: true })}>พัก</button>
              )}
            />

            {st.resting.length > 0 && (
              <div className="card">
                <b>พักอยู่ ({st.resting.length})</b>
                {st.resting.map((p) => (
                  <div className="q" key={p.id}>
                    <Lv level={p.level} /><span style={{ flex: 1 }}>{p.nickname}</span>
                    <span className="mut">เล่น {p.gamesPlayed} เกม</span>
                    <button className="pill" disabled={busy} onClick={() => act({ type: "rest", spId: p.id, resting: false })}>กลับมาเล่น</button>
                  </div>
                ))}
              </div>
            )}

            <GamesCard players={st.players} />
            <button className="btn ghost" style={{ marginBottom: 12 }} onClick={() => setSheet("players")}>👥 จัดการผู้เล่น / เพิ่มคน</button>
            {s.status === "live" ? (
              <button className="btn red" disabled={busy} onClick={() => confirm("จบก๊วนวันนี้? เกมที่เล่นอยู่จะถูกนับว่าจบ") && act({ type: "end_session" })}>ปิดก๊วน</button>
            ) : (
              <button className="btn" disabled={busy} onClick={() => act({ type: "reopen" })}>เปิดก๊วนอีกครั้ง</button>
            )}
            <p className="mut" style={{ textAlign: "center", marginTop: 10 }}>เล่นไปแล้ว {st.gamesFinished} เกม</p>
          </>
        )}
        <button
          className="btn sm"
          style={{ background: "none", color: "#c44", marginTop: 12 }}
          onClick={async () => {
            if (!confirm(`ลบก๊วน “${s.name}” และประวัติทั้งหมด?`)) return;
            await api(`/api/sessions/${sid}`, "DELETE").then(() => router.push("/home")).catch((e) => flash(e.message));
          }}
        >
          ลบก๊วนนี้
        </button>
      </div>

      {sheet === "saved" && <SavedSheet st={st} act={act} close={() => setSheet(null)} />}
      {sheet === "settings" && <SettingsSheet st={st} act={act} close={() => setSheet(null)} />}
      {sheet === "players" && (
        <Sheet close={() => setSheet(null)} title="จัดการผู้เล่น">
          <Setup st={st} act={act} busy={busy} openSaved={() => setSheet("saved")} cycleLevel={cycleLevel} embedded />
        </Sheet>
      )}
      {sheet && typeof sheet === "object" && (
        <SwapSheet st={st} matchId={sheet.swap.matchId} out={sheet.swap.out} close={() => setSheet(null)} act={act} />
      )}
      {toast && <div className="toast">{toast}</div>}
      <BottomNav active="live" liveHref={`/sessions/${sid}`} />
    </>
  );
}

type Act = (b: Record<string, unknown>) => Promise<boolean>;

function Sheet({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ marginBottom: 10 }}><b style={{ fontSize: 17 }}>{title}</b><button className="x" style={{ color: "#888" }} onClick={close}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

function Setup({ st, act, busy, openSaved, cycleLevel, embedded }: { st: SessionState; act: Act; busy: boolean; openSaved: () => void; cycleLevel: (p: SessionPlayerView) => void; embedded?: boolean }) {
  const [name, setName] = useState("");
  const [level, setLevel] = useState<Level | null>(null);
  const s = st.session;
  async function add() {
    if (!name.trim() || !level) return;
    if (await act({ type: "add", nickname: name, level })) {
      setName("");
      setLevel(null);
    }
  }
  const statusLabel: Record<string, string> = { waiting: "รอคิว", playing: "กำลังเล่น", resting: "พัก", left: "กลับแล้ว" };
  return (
    <>
      {!embedded && (
        <div className="card">
          <div className="row">
            <b>จำนวนคอร์ท</b>
            <div className="row" style={{ gap: 14 }}>
              <button className="step" disabled={busy} onClick={() => act({ type: "settings", patch: { courts: Math.max(1, s.courts - 1) } })}>−</button>
              <b style={{ fontSize: 22 }}>{s.courts}</b>
              <button className="step on" disabled={busy} onClick={() => act({ type: "settings", patch: { courts: Math.min(10, s.courts + 1) } })}>＋</button>
            </div>
          </div>
        </div>
      )}
      <div className="card">
        <b>เพิ่มผู้เล่น</b>
        <input className="inp" placeholder="ชื่อเล่น เช่น บอล" style={{ margin: "10px 0" }} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <LevelPicker value={level} onChange={setLevel} />
        <button className="btn sm" style={{ marginTop: 10 }} disabled={busy || !name.trim() || !level} onClick={add}>＋ เพิ่ม</button>
      </div>
      <div className="card">
        <div className="row">
          <b>รายชื่อในก๊วน ({st.players.length})</b>
          <button className="pill" onClick={openSaved}>จากรายชื่อที่บันทึกไว้ ＋</button>
        </div>
        <p className="mut" style={{ marginTop: 4 }}>แตะป้ายระดับเพื่อเปลี่ยนระดับ</p>
        {st.players.map((p) => (
          <div className="q" key={p.id} style={p.status === "left" ? { opacity: 0.5 } : undefined}>
            <button style={{ background: "none", border: 0 }} disabled={busy} onClick={() => cycleLevel(p)}><Lv level={p.level} /></button>
            <span style={{ flex: 1 }}>{p.nickname}</span>
            {s.status !== "scheduled" && <span className="mut">{statusLabel[p.status]}</span>}
            {p.status === "left" ? (
              <button className="pill" disabled={busy} onClick={() => act({ type: "rejoin", spId: p.id })}>กลับมา</button>
            ) : (
              p.status !== "playing" && (
                <button className="x" disabled={busy} onClick={() => (p.gamesPlayed === 0 || confirm(`${p.nickname} กลับบ้านแล้ว? (ยังนับรวมในค่าใช้จ่าย)`)) && act({ type: "remove", spId: p.id })}>✕</button>
              )
            )}
          </div>
        ))}
      </div>
      {!embedded && (
        <button className="btn" disabled={busy || st.players.length < 4} onClick={() => act({ type: "start" })}>
          {st.players.length < 4 ? "ต้องมีผู้เล่นอย่างน้อย 4 คน" : "เริ่มก๊วน 🏸"}
        </button>
      )}
    </>
  );
}

function SavedSheet({ st, act, close }: { st: SessionState; act: Act; close: () => void }) {
  const [list, setList] = useState<Saved[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  useEffect(() => {
    api<Saved[]>("/api/players", "GET").then(setList).catch(() => setList([]));
  }, []);
  const inSession = new Set(st.players.map((p) => p.playerId));
  const avail = (list ?? []).filter((p) => !inSession.has(p.id) && p.nickname.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id: string) => {
    const n = new Set(pick);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setPick(n);
  };
  return (
    <Sheet title="เลือกจากรายชื่อที่บันทึกไว้" close={close}>
      <input className="inp" placeholder="🔎 ค้นหา" value={q} onChange={(e) => setQ(e.target.value)} />
      {list === null && <p className="mut" style={{ padding: 12 }}>กำลังโหลด…</p>}
      {list && avail.length === 0 && <p className="mut" style={{ padding: 12 }}>ไม่มีรายชื่อให้เลือก</p>}
      {avail.map((p) => (
        <label className="q" key={p.id} style={{ cursor: "pointer" }}>
          <input type="checkbox" checked={pick.has(p.id)} onChange={() => toggle(p.id)} style={{ width: 20, height: 20 }} />
          <Lv level={p.level} /><span style={{ flex: 1 }}>{p.nickname}</span>
        </label>
      ))}
      <button className="btn" style={{ marginTop: 12 }} disabled={!pick.size} onClick={async () => (await act({ type: "add", playerIds: [...pick] })) && close()}>
        เพิ่ม {pick.size || ""} คน
      </button>
    </Sheet>
  );
}

function SettingsSheet({ st, act, close }: { st: SessionState; act: Act; close: () => void }) {
  const s = st.session;
  const [f, setF] = useState({ name: s.name, location: s.location ?? "", play_date: s.play_date, start_time: s.start_time?.slice(0, 5) ?? "", end_time: s.end_time?.slice(0, 5) ?? "", total_price: String(s.total_price), courts: s.courts });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title="ตั้งค่าก๊วน" close={close}>
      <label className="f">ราคารวม (บาท)</label>
      <input className="inp" inputMode="decimal" value={f.total_price} onChange={set("total_price")} />
      <p className="mut" style={{ marginTop: 4 }}>หารเท่ากัน {st.headcount} คน</p>
      <div className="row" style={{ marginTop: 12 }}>
        <b>จำนวนคอร์ท</b>
        <div className="row" style={{ gap: 14 }}>
          <button className="step" onClick={() => setF({ ...f, courts: Math.max(1, f.courts - 1) })}>−</button>
          <b style={{ fontSize: 22 }}>{f.courts}</b>
          <button className="step on" onClick={() => setF({ ...f, courts: Math.min(10, f.courts + 1) })}>＋</button>
        </div>
      </div>
      <label className="f">ชื่อก๊วน</label>
      <input className="inp" value={f.name} onChange={set("name")} />
      <label className="f">สนาม</label>
      <input className="inp" value={f.location} onChange={set("location")} />
      <label className="f">วันที่</label>
      <input className="inp" type="date" value={f.play_date} onChange={set("play_date")} />
      <div className="row">
        <div style={{ flex: 1 }}><label className="f">เริ่ม</label><input className="inp" type="time" value={f.start_time} onChange={set("start_time")} /></div>
        <div style={{ flex: 1 }}><label className="f">เลิก</label><input className="inp" type="time" value={f.end_time} onChange={set("end_time")} /></div>
      </div>
      <button className="btn" style={{ marginTop: 14 }} onClick={async () => (await act({ type: "settings", patch: { ...f, total_price: Number(f.total_price || 0) } })) && close()}>บันทึก</button>
    </Sheet>
  );
}

function SwapSheet({ st, matchId, out, act, close }: { st: SessionState; matchId: string; out: SessionPlayerView; act: Act; close: () => void }) {
  const court = st.courts.find((c) => c.match?.id === matchId);
  if (!court?.match) return null;
  const inA = court.match.teamA.some((p) => p.playerId === out.playerId);
  const otherTeam = inA ? court.match.teamB : court.match.teamA;
  const candidates = [...st.queue, ...st.resting];
  const go = async (inPlayerId: string) => (await act({ type: "swap", matchId, outPlayerId: out.playerId, inPlayerId })) && close();
  return (
    <Sheet title={`สลับ ${out.nickname} (คอร์ท ${court.courtNo})`} close={close}>
      <p className="h">สลับทีมกับ</p>
      {otherTeam.map((p) => (
        <button className="q" key={p.playerId} style={{ width: "100%", background: "none", border: 0, borderBottom: "1px solid #eef3f0", cursor: "pointer" }} onClick={() => go(p.playerId)}>
          <Lv level={p.level} /><span style={{ flex: 1, textAlign: "left" }}>{p.nickname}</span><span className="pill">⇄</span>
        </button>
      ))}
      <p className="h" style={{ marginTop: 14 }}>เปลี่ยนเป็นคนในคิว</p>
      {candidates.length === 0 && <p className="mut">ไม่มีคนรอคิว</p>}
      {candidates.map((p) => (
        <button className="q" key={p.playerId} style={{ width: "100%", background: "none", border: 0, borderBottom: "1px solid #eef3f0", cursor: "pointer" }} onClick={() => go(p.playerId)}>
          <Lv level={p.level} /><span style={{ flex: 1, textAlign: "left" }}>{p.nickname}</span>
          <span className="mut">{p.status === "resting" ? "พัก" : `เล่น ${p.gamesPlayed} เกม`}</span>
        </button>
      ))}
    </Sheet>
  );
}
