"use client";
import { baht } from "@/components/ui";
import { useEffect, useState } from "react";
import { ConfirmEnd, CourtCard, GamesCard, QueueCard, TeamQueueCard } from "@/components/court";
import { Av, Lv, thaiDate, timeRange } from "@/components/ui";
import { LEVEL_LABEL, LEVEL_POINTS, LEVELS, type Level } from "@/lib/levels";
import { canEndMatch } from "@/lib/player-flow";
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
    <>
      <Splash code={code} />
      <div className="top">
        <div className="top-row">
          <div className="titles">
            <p>👀 ดูอย่างเดียว · {me || viewer.isOrganizer ? "กดจบเกมของคุณได้ · " : ""}{online ? "อัปเดตสด" : "ออฟไลน์ กำลังลองใหม่…"}</p>
            <h1>{s.name}</h1>
            <p>{[s.location, `${thaiDate(s.play_date)} ${timeRange(s.start_time, s.end_time)}`].filter(Boolean).join(" · ")}</p>
          </div>
          {!viewer.account ? (
            <a className="login-chip" href={`/api/auth/line/login?player=${code}`}><span className="line-ico">L</span>เข้า LINE</a>
          ) : me ? (
            <a className="login-chip me" href={`/profile?from=${code}`}><Av name={me.nickname} src={viewer.account.picture} />โปรไฟล์</a>
          ) : (
            <button type="button" className="login-chip me" onClick={() => setRegistering(true)}><Av name={viewer.account.name ?? "?"} src={viewer.account.picture} />{viewer.account.name ?? "ลงทะเบียน"}</button>
          )}
        </div>
      </div>
      <div className="wrap" style={{ paddingBottom: 30 }}>
        {s.status !== "scheduled" && <Tabs tab={tab} onTab={setTab} />}
        {me && viewer.account && tab === "queue" && <MeBar st={st} name={me.nickname} picture={viewer.account.picture} playerId={me.playerId} code={code} />}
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
              <div className="q" key={p.id}><Lv level={p.level} /><span>{p.nickname}</span></div>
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
            <b>พักอยู่</b>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>{st.resting.map((p) => <span className="pill" key={p.id}>{p.nickname}</span>)}</div>
          </div>
        )}
        {s.status !== "scheduled" && <GamesCard players={st.players} />}
        </>)}
      </div>
      {endCourt !== null && st.courts[endCourt - 1]?.match?.started && (
        <ConfirmEnd
          court={st.courts[endCourt - 1]}
          teams={st.teams}
          nextAuto={st.nextAuto}
          players={st.players}
          busy={busy}
          onCancel={() => setEndCourt(null)}
          subtitle="ผู้เล่นในเกมนี้กดบันทึกผลได้"
          onConfirm={(winner) => {
            const m = st.courts[endCourt - 1].match!;
            setEndCourt(null);
            endGame(m.id, winner);
          }}
        />
      )}
      {registering && viewer.account && (
        <RegisterSheet
          code={code}
          account={viewer.account}
          close={() => setRegistering(false)}
          done={(v) => {
            setViewer(v);
            setRegistering(false);
            setToast("ลงทะเบียนแล้ว · ผู้จัดจะเพิ่มคุณเข้าคิว");
            setTimeout(() => setToast(""), 2500);
          }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}

/** "คุณคือ «ชื่อ»" with where you are now, links to the profile. */
function MeBar({ st, name, picture, playerId, code }: { st: PublicState; name: string; picture: string | null; playerId: string; code: string }) {
  const sp = st.players.find((p) => p.playerId === playerId);
  const court = st.courts.find((c) => c.match && [...c.match.teamA, ...c.match.teamB].some((p) => p.playerId === playerId));
  const where = !sp || sp.status === "left"
    ? "ยังไม่อยู่ในก๊วนนี้ · ผู้จัดเป็นคนเพิ่มเข้าคิว"
    : court ? `${court.match!.started ? "กำลังเล่น" : "รอเริ่ม"} · คอร์ท ${court.label}` : sp.status === "resting" ? "พักอยู่" : "รอคิว";
  return (
    <a className="me-bar" href={`/profile?from=${code}`}>
      <Av name={name} src={picture} size="md" />
      <div className="who"><b>คุณคือ «{name}»</b><span className="mut">{where}</span></div>
      <span className="pill">โปรไฟล์ →</span>
    </a>
  );
}

/** ลงทะเบียนเล่นก๊วนนี้: LINE avatar, nickname (from the LINE name, editable), level. Roster only. */
function RegisterSheet({ code, account, close, done }: { code: string; account: NonNullable<Viewer["account"]>; close: () => void; done: (v: Viewer) => void }) {
  const [nickname, setNickname] = useState((account.name ?? "").slice(0, 40));
  const [level, setLevel] = useState<Level | null>(null);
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
        <label className="f">ระดับมือ</label>
        <div className="row" style={{ gap: 6, margin: "10px 0" }}>
          {LEVELS.map((l) => (
            <button type="button" key={l} className={`chip ${level === l ? `on-${l}` : `c-${l}`}`} onClick={() => setLevel(l)}>
              <span>{LEVEL_LABEL[l]}<br /><small>ระดับ {LEVEL_POINTS[l]}</small></span>
            </button>
          ))}
        </div>
        <p className="mut" style={{ margin: "8px 0 14px" }}>มือใหม่ → เก่งสุด · ผู้จัดแก้ระดับทีหลังได้</p>
        <div className="hint" style={{ marginBottom: 14 }}>
          หลังลงทะเบียน ชื่อของคุณจะอยู่ในรายชื่อของก๊วนนี้ · ผู้จัดเป็นคนเพิ่มเข้าคิว<br />
          · ชื่อเล่น: <b>{nickname.trim() || "—"}</b> · ระดับ: <b>{level ? LEVEL_LABEL[level] : "—"}</b>
        </div>
        {err && <p className="hint-bad">⚠ {err}</p>}
        <button className="btn" style={{ marginBottom: 8 }} disabled={busy || !nickname.trim() || !level} onClick={submit}>✓ ลงทะเบียน</button>
        <button className="btn ghost" onClick={close}>ข้ามไว้ก่อน · ดูอย่างเดียว</button>
      </div>
    </div>
  );
}
