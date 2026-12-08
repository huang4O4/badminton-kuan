"use client";
import { baht } from "@/components/ui";
import { useEffect, useState } from "react";
import { ConfirmEnd, CourtCard, GamesCard, QueueCard, TeamQueueCard } from "@/components/court";
import { Av, LevelsProvider, Lv, thaiDate, timeRange } from "@/components/ui";
import { LevelPicker } from "@/components/level-picker";
import { canEndMatch } from "@/lib/player-flow";
import { HOME_LABEL, notReadyLabel } from "@/lib/ready";
import Splash from "@/components/splash";
import { RankTab, Tabs, type Tab } from "@/components/rank";
import type { CourtView, SessionInfo, SessionState, Viewer } from "@/lib/types";

type PublicState = Omit<SessionState, "session"> & { session: Omit<SessionInfo, "id"> };

/** Read-only viewer; polls the public API every 4 s (pauses when the tab is hidden). */
export default function PublicView({ code, initial, viewer: initialViewer }: { code: string; initial: PublicState; viewer: Viewer }) {
  const [st, setSt] = useState(initial);
  const [viewer, setViewer] = useState(initialViewer);
  // first LINE login on this gang: ask for nickname + level (ข้ามไว้ก่อน closes it; the chip reopens it)
  const [registering, setRegistering] = useState(!!initialViewer.account && !initialViewer.player);
  const me = viewer.player;
  const canEnd = (c: CourtView) => !!c.match && canEndMatch([...c.match.teamA, ...c.match.teamB].map((p) => p.playerId), { isOrganizer: viewer.isOrganizer, playerId: me?.playerId ?? null });
  const [online, setOnline] = useState(true);
  const [endCourt, setEndCourt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("queue");
  const [toast, setToast] = useState("");
  const [homeAsk, setHomeAsk] = useState(false);
  /** ready = พร้อม / ไม่พร้อม; "home" = ไม่ไหวเลี้ยว (after the confirm sheet) */
  async function setReady(ready: boolean | "home") {
    setBusy(true);
    try {
      const body = ready === "home" ? { home: true } : { ready };
      const r = await fetch(`/api/public/${code}/ready`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error ?? "เกิดข้อผิดพลาด");
      setSt(data.state as PublicState);
      setHomeAsk(false);
      setToast(ready === "home" ? "🏠 กลับบ้านแล้ว · ขับรถดี ๆ นะ" : ready ? "✓ พร้อมแล้ว · เข้าคิว" : "😴 พัก · ระบบข้ามคุณไปก่อน");
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
      setTimeout(() => setToast(""), 2500);
    }
  }
  async function endGame(matchId: string, winner: "A" | "B") {
    setBusy(true);
    try {
      const r = await fetch(`/api/public/${code}/end`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ matchId, winner }) });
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
    <LevelsProvider levels={s.levels}>
      <div className="pv">
      <Splash code={code} />
      <div className="top">
        <div className="top-row">
          <div className="titles">
            <p>👀 ดูอย่างเดียว · {me || viewer.isOrganizer ? "กดจบเกมของคุณได้ · " : ""}{online ? "อัปเดตสด" : "ออฟไลน์ กำลังลองใหม่…"}</p>
            <h1>{s.name}</h1>
            <p>{[s.location, `${thaiDate(s.play_date)} ${timeRange(s.start_time, s.end_time)}`].filter(Boolean).join(" · ")}</p>
          </div>
          {!viewer.account ? (
            <a className="login-chip" href={`/s/${code}/login`}><span className="line-ico">L</span>เข้า LINE</a>
          ) : me ? (
            <a className="login-chip me" href={`/profile?from=${code}`}><Av name={me.nickname} src={viewer.account.picture} />โปรไฟล์</a>
          ) : (
            <button type="button" className="login-chip me" onClick={() => setRegistering(true)}><Av name={viewer.account.name ?? "?"} src={viewer.account.picture} />{viewer.account.name ?? "ลงทะเบียน"}</button>
          )}
        </div>
      </div>
      <div className="wrap" style={{ paddingBottom: 30 }}>
        {s.status !== "scheduled" && <Tabs tab={tab} onTab={setTab} />}
        {me && viewer.account && tab === "queue" && s.status !== "ended" && (
          <MeBar st={st} name={me.nickname} picture={viewer.account.picture} playerId={me.playerId} code={code} busy={busy} onReady={setReady} onHome={() => setHomeAsk(true)} />
        )}
        {s.status !== "scheduled" && tab === "rank" ? <RankTab st={st} /> : (<>
        <div className="card row">
          <b>ค่าใช้จ่าย คนละ {baht(st.perPerson)} บาท</b>
          <span className="mut">{st.headcount} คน · คอร์ท {s.court_numbers.join(", ")}</span>
        </div>
        {s.status === "scheduled" && (
          <div className="card">
            <b>ยังไม่เริ่มก๊วน</b>
            <p className="mut">รายชื่อ ({st.players.length} คน)</p>
            {st.players.map((p) => (
              <div className={`q${p.status === "resting" ? " nr" : ""}`} key={p.id}><Lv level={p.level} /><span style={{ flex: 1 }}>{p.nickname}</span>{p.status === "resting" && <span className="tagnr">{notReadyLabel(p.arrived)}</span>}{p.status === "left" && <span className="tagnr">{HOME_LABEL}</span>}</div>
            ))}
          </div>
        )}
        {s.status === "ended" && <div className="card"><b>ก๊วนนี้จบแล้ว</b><p className="mut">เล่นทั้งหมด {st.gamesFinished} เกม</p></div>}
        {s.status === "live" &&
          st.courts.map((c) => (
            <CourtCard key={c.courtNo} court={c} emptyText="คอร์ทว่าง · รอผู้จัดจัดคู่">
              {c.match && !c.match.started && (
                <p className="mut" style={{ marginTop: 8 }}>
                  {c.match.busy.length
                    ? `⏳ รอ ${c.match.busy.map((b) => st.players.find((p) => p.playerId === b.playerId)?.nickname ?? "?").join(", ")} เล่นจบก่อนเริ่มเกม`
                    : "รอผู้จัดกดเริ่มเกม"}
                </p>
              )}
              {c.match?.started && canEnd(c) && (
                <button className="btn red" style={{ marginTop: 12 }} disabled={busy} onClick={() => setEndCourt(c.courtNo)}>จบเกม</button>
              )}
            </CourtCard>
          ))}
        {s.status === "live" && st.teams.length > 0 && (
          <>
            <div className="h">คิวทีมรอ</div>
            <TeamQueueCard teams={st.teams} players={st.players} />
          </>
        )}
        {s.status === "live" && (
          <>
            <div className="h">คิวผู้เล่น</div>
            <QueueCard queue={st.queue} />
          </>
        )}
        {s.status === "live" && st.resting.length > 0 && (
          <div className="card">
            <div className="row"><b>ไม่พร้อม ({st.resting.length})</b><span className="mut">ไม่ถูกจัดลงคอร์ท</span></div>
            {st.resting.map((p) => (
              <div className="q nr" key={p.id}><Av name={p.nickname} src={p.pictureUrl} /><Lv level={p.level} /><span style={{ flex: 1 }}>{p.nickname}</span><span className="tagnr">{notReadyLabel(p.arrived)}</span></div>
            ))}
          </div>
        )}
        {s.status !== "scheduled" && <GamesCard players={st.players} />}
        </>)}
      </div>
      {endCourt !== null && st.courts.find((c) => c.courtNo === endCourt)?.match?.started && (
        <ConfirmEnd
          court={st.courts.find((c) => c.courtNo === endCourt)!}
          teams={st.teams}
          nextAuto={st.nextAuto}
          players={st.players}
          busy={busy}
          onCancel={() => setEndCourt(null)}
          subtitle="ผู้เล่นในเกมนี้กดบันทึกผลได้"
          onConfirm={(winner) => {
            const m = st.courts.find((c) => c.courtNo === endCourt)!.match!;
            setEndCourt(null);
            endGame(m.id, winner);
          }}
        />
      )}
      {registering && viewer.account && (
        <RegisterSheet
          code={code}
          levels={s.levels}
          account={viewer.account}
          close={() => setRegistering(false)}
          done={(v) => {
            setViewer(v);
            setRegistering(false);
            setToast(s.status === "ended" ? "ลงทะเบียนแล้ว" : "ลงทะเบียนแล้ว · มาถึงสนามกดพร้อมเล่น");
            setTimeout(() => setToast(""), 2500);
          }}
        />
      )}
      {homeAsk && (
        <div className="sheet-bg" onClick={() => setHomeAsk(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="grab" />
            <h2 className="sheet-h">ไม่ไหวเลี้ยวจริงดิ? 🥲</h2>
            <p className="sheet-sub">ทีมตรงข้ามยังแรงเหลือนะ จะกลับจริงหรอ? กดแล้วกลับบ้านเลย ขับรถดี ๆ ปลอดภัยนะ 🚗</p>
            <button className="btn" style={{ marginBottom: 8 }} disabled={busy} onClick={() => setHomeAsk(false)}>ยังไหว สู้ต่อ!</button>
            <button className="btn ghost" disabled={busy} onClick={() => setReady("home")}>ไม่ไหวเลี้ยว กลับบ้าน</button>
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
      </div>
    </LevelsProvider>
  );
}

/**
 * My status bar (my name): where you are now and your own status buttons (locked while a game you're in has started):
 * ยังไม่มา → พร้อมเล่น · พร้อม / พัก → ไม่พร้อม | พร้อมเล่น | ไม่ไหวเลี้ยว · กลับบ้าน (left) → no buttons (organizer's กลับมา).
 */
function MeBar({ st, name, picture, playerId, code, busy, onReady, onHome }: { st: PublicState; name: string; picture: string | null; playerId: string; code: string; busy: boolean; onReady: (ready: boolean) => void; onHome: () => void }) {
  const sp = st.players.find((p) => p.playerId === playerId);
  const court = st.courts.find((c) => c.match && [...c.match.teamA, ...c.match.teamB].some((p) => p.playerId === playerId));
  const home = sp?.status === "left";
  const inSession = !!sp && !home;
  const playing = st.courts.some((c) => c.match?.started && [...c.match.teamA, ...c.match.teamB].some((p) => p.playerId === playerId));
  const ready = sp?.status === "waiting" || (sp?.status === "playing" && !playing);
  const notArrived = !sp || (sp.status === "resting" && !sp.arrived); // also: in the roster but not in this ก๊วน yet
  const queueNo = st.queue.findIndex((p) => p.playerId === playerId) + 1;
  const where = home
    ? "กลับบ้านแล้ว · ให้ผู้จัดกดกลับมาให้ถ้าจะเล่นต่อ"
    : !inSession
    ? "ยังไม่อยู่ในก๊วนนี้ · กดพร้อมเล่นเพื่อเข้าก๊วน"
    : court ? `${court.match!.started ? "กำลังเล่น" : "รอเริ่ม"} · คอร์ท ${court.label}`
    : ready ? (queueNo > 0 ? `รอคิว · ลำดับที่ ${queueNo}` : "รอคิว")
    : notArrived ? "ยังไม่มา · ระบบจะไม่จัดคุณลงคอร์ท" : "พักอยู่ · ระบบข้ามคุณไปก่อน";
  const pill = home ? { c: "home", t: HOME_LABEL } : playing ? { c: "ok", t: "กำลังเล่น" } : ready ? { c: "ok", t: "พร้อม" } : { c: "no", t: notReadyLabel(!notArrived) };
  return (
    <div className="ready-card">
      <div className="who">
        <Av name={name} src={picture} size="md" />
        <a href={`/profile?from=${code}`} style={{ flex: 1, minWidth: 0, color: "inherit", textDecoration: "none" }}>
          <b>{name}{sp?.helper && inSession && <span className="helper-tag">🛠 ผู้ช่วย</span>}</b><span className="mut">{where}</span>
        </a>
        {sp && <span className={`stat-pill ${pill.c}`}><span className="d" />{pill.t}</span>}
      </div>
      {sp?.helper && inSession && <a className="helper-link" href={`/s/${code}/manage`}>🛠 จัดการคอร์ท</a>}
      {!home && notArrived && (
        <>
          <button type="button" className="btn ok-one" disabled={busy} onClick={() => onReady(true)}>✓ พร้อมเล่น</button>
          <p className="mut" style={{ marginTop: 8, textAlign: "center" }}>มาถึงสนามแล้ว กด <b style={{ color: "var(--ink)" }}>พร้อมเล่น</b></p>
        </>
      )}
      {inSession && !notArrived && (
        <>
          <div className="seg" role="group" aria-label="สถานะของฉัน">
            <button type="button" className={!ready && !playing ? "on-no" : ""} disabled={busy || playing} aria-pressed={!ready && !playing} onClick={() => ready && onReady(false)}>{ready || playing ? "😴 ไม่พร้อม" : "😴 พัก"}</button>
            <button type="button" className={ready || playing ? "on-ok" : ""} disabled={busy || playing} aria-pressed={ready || playing} onClick={() => !ready && !playing && onReady(true)}>✓ พร้อมเล่น</button>
            <button type="button" className="home" disabled={busy || playing} onClick={onHome}>🏠 ไม่ไหวเลี้ยว</button>
          </div>
          <p className="mut" style={{ marginTop: 8, textAlign: "center" }}>
            {playing ? "ระหว่างเล่นเปลี่ยนไม่ได้ · จบเกมแล้วค่อยกด" : court ? <>ยังไม่พร้อม กด <b style={{ color: "var(--ink)" }}>ไม่พร้อม</b> · ระบบหาคนแทนให้</> : ready ? <>อยากพัก กด <b style={{ color: "var(--ink)" }}>ไม่พร้อม</b> · เลิกเล่นแล้ว กด <b style={{ color: "var(--ink)" }}>ไม่ไหวเลี้ยว</b></> : <>หายเหนื่อยแล้ว กด <b style={{ color: "var(--ink)" }}>พร้อมเล่น</b></>}
          </p>
        </>
      )}
    </div>
  );
}

/** ลงทะเบียนเล่นก๊วนนี้: LINE avatar, nickname (from the LINE name, editable), level. Roster + this ก๊วน as ไม่พร้อม. */
function RegisterSheet({ code, levels, account, close, done }: { code: string; levels: string[]; account: NonNullable<Viewer["account"]>; close: () => void; done: (v: Viewer) => void }) {
  const [nickname, setNickname] = useState((account.name ?? "").slice(0, 40));
  const [level, setLevel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit() {
    if (!nickname.trim() || !level) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch(`/api/public/${code}/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nickname, level }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error ?? "เกิดข้อผิดพลาด");
      done(data as Viewer);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" style={{ maxHeight: "92%", overflow: "auto" }}>
        <div className="grab" />
        <h2 className="sheet-h">ลงทะเบียนเล่นก๊วนนี้</h2>
        <p className="sheet-sub">ครั้งแรกหลังเข้า LINE · กรอกชื่อเล่นกับระดับมือ</p>
        <div className="reg-avatar"><Av name={nickname || account.name || "?"} src={account.picture} size="lg" /></div>
        <p className="mut" style={{ textAlign: "center", margin: "-4px 0 14px" }}>รูปจากโปรไฟล์ LINE · ไม่ต้องอัปโหลด</p>
        <label className="f" style={{ marginTop: 0 }}>ชื่อเล่น</label>
        <input className="inp" value={nickname} maxLength={40} onChange={(e) => setNickname(e.target.value)} />
        <p className="mut" style={{ margin: "6px 0 12px" }}>ดึงจากชื่อ LINE ได้ · แก้เป็นชื่อที่เพื่อนเรียกได้</p>
        <label className="f">ระดับมือ <span className="mut" style={{ fontWeight: 400 }}>({levels.length} ระดับของก๊วนนี้)</span></label>
        <div style={{ margin: "10px 0" }}><LevelPicker levels={levels} value={level} onChange={setLevel} legend={false} /></div>
        <p className="mut" style={{ margin: "8px 0 14px" }}>มือใหม่ → เก่งสุด · ผู้จัดแก้ระดับทีหลังได้</p>
        <div className="hint" style={{ marginBottom: 14 }}>
          หลังลงทะเบียน ชื่อของคุณจะอยู่ในรายชื่อของก๊วนนี้ · ผู้จัดเป็นคนเพิ่มเข้าคิว<br />
          · ชื่อเล่น: <b>{nickname.trim() || "—"}</b> · ระดับ: <b>{level ?? "—"}</b>
        </div>
        {err && <p className="hint-bad">⚠ {err}</p>}
        <button className="btn" style={{ marginBottom: 8 }} disabled={busy || !nickname.trim() || !level} onClick={submit}>✓ ลงทะเบียน</button>
        <button className="btn ghost" onClick={close}>ข้ามไว้ก่อน · ดูอย่างเดียว</button>
      </div>
    </div>
  );
}
