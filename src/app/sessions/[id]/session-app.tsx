"use client";
import { baht } from "@/components/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmEnd, CourtCard, GamesCard, QueueCard, TeamQueueCard, teamPoints } from "@/components/court";
import { LevelPicker } from "@/components/level-picker";
import { CourtNumbersEditor, courtNumbersValid } from "@/components/court-numbers";
import { RankTab, Tabs, type Tab } from "@/components/rank";
import { Av, BottomNav, LevelsProvider, Lv, thaiDate, timeRange } from "@/components/ui";
import { api, bangkokToday } from "@/lib/client";
import { HOME_LABEL, notReadyLabel, onCourtLabel } from "@/lib/ready";
import { reopenError } from "@/lib/reopen";
import { busyHint, reservableGroups } from "@/lib/reservations";
import { moveSide, picked, sidesOf, slotsFrom, toggleSlot, type Slots } from "@/lib/team-slots";
import type { OrganizerSelf } from "@/lib/engine";
import type { QueueTeamView, SessionPlayerView, SessionState } from "@/lib/types";

const nameOf = (st: { players: SessionPlayerView[] }, id: string) => st.players.find((p) => p.playerId === id)?.nickname ?? "?";

/**
 * Organizer page. With `helperCode` it is the 🛠 ผู้ช่วย page (/s/[code]/manage): court / queue / team screens only,
 * talking to /api/public/[code]/manage (court actions; the server re-checks helper rights on every request).
 */
export default function SessionApp({ initial, self: initialSelf, helperCode }: { initial: SessionState; self: OrganizerSelf | null; helperCode?: string }) {
  const router = useRouter();
  const [st, setSt] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [self, setSelf] = useState(initialSelf);
  const [toast, setToast] = useState("");
  const [sheet, setSheet] = useState<
    null | "settings" | "players" | "reopen" | { edit: { matchId: string; out: SessionPlayerView } } | { team: QueueTeamView | null } | { menu: SessionPlayerView }
  >(null);
  const [endCourt, setEndCourt] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("queue");
  const s = st.session;
  const sid = s.id;
  const helper = !!helperCode;
  const apiUrl = helper ? `/api/public/${helperCode}/manage` : `/api/sessions/${sid}`;

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 2500);
  };

  // last pressed button, so `act` can show a spinner on it while the request runs
  const pressed = useRef<{ el: HTMLButtonElement; at: number } | null>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("button");
      pressed.current = el ? { el, at: Date.now() } : null;
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  const act = useCallback(
    async (body: Record<string, unknown>) => {
      const p = pressed.current;
      const mark = p && Date.now() - p.at < 1000 && document.contains(p.el) ? p.el : null;
      pressed.current = null;
      mark?.setAttribute("data-loading", "");
      setBusy(true);
      try {
        const next = await api<SessionState & { selfPlayerId?: string }>(apiUrl, "POST", body);
        setSt(next);
        if (next.selfPlayerId) setSelf((m) => m && { ...m, playerId: next.selfPlayerId! });
        return true;
      } catch (e) {
        flash((e as Error).message);
        return false;
      } finally {
        mark?.removeAttribute("data-loading");
        setBusy(false);
      }
    },
    [apiUrl],
  );

  // light polling so a second device stays in sync
  useEffect(() => {
    if (s.status !== "live") return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      try {
        setSt(await api<SessionState>(apiUrl, "GET"));
      } catch {}
    }, 5000); // share-link viewers can end games too, so keep this fresh
    return () => clearInterval(t);
  }, [apiUrl, s.status]);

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

  const [lvEdit, setLvEdit] = useState<SessionPlayerView | null>(null);
  const active = st.players.filter((p) => p.status !== "left");

  return (
    <LevelsProvider levels={s.levels}>
      {helper && <div className="helper-band">🛠 โหมดผู้ช่วย · จัดคอร์ทได้ · ลบ/ตั้งค่าก๊วนไม่ได้</div>}
      <div className="top" style={{ paddingBottom: 14 }}>
        <div className="row">
          <div style={{ minWidth: 0 }}>
            <p><Link href={helper ? `/s/${helperCode}` : "/home"}>←</Link> {s.status === "live" ? <span className="live-pill"><span className="dot" />กำลังเล่น · {active.length} คน</span> : s.status === "ended" ? "จบแล้ว" : "ตั้งค่าก๊วน"}</p>
            <h1>{s.name}</h1>
            <p>{[s.location, `${thaiDate(s.play_date)} ${timeRange(s.start_time, s.end_time)}`].filter(Boolean).join(" · ")}</p>
          </div>
          {!helper && <button className="pill" style={{ background: "#fff", padding: "8px 12px" }} onClick={share}>🔗 แชร์ลิงก์</button>}
        </div>
        {s.status === "live" && !helper && (
          <button className="tog" disabled={busy} onClick={() => act({ type: "auto_start", on: !s.auto_start })} aria-pressed={s.auto_start}>
            เริ่มเกมอัตโนมัติ <span className={`sw${s.auto_start ? " on" : ""}`} /> {s.auto_start ? "เปิด" : "ปิด"}
          </button>
        )}
        {!helper && s.status !== "ended" && st.lineAdmin && (
          <>
            <button className="tog" disabled={busy} onClick={() => act({ type: "line_notify", on: !s.line_notify })} aria-pressed={s.line_notify}>
              แจ้งเตือน LINE <span className={`sw${s.line_notify ? " on" : ""}`} /> {s.line_notify ? "เปิด" : "ปิด"}
            </button>
            <p>เดือนนี้ใช้ไป {st.lineAdmin.sent} / {st.lineAdmin.limit} ข้อความ · เพื่อน OA {st.lineAdmin.friends} จาก {st.lineAdmin.players} คน</p>
            {(st.lineAdmin.exhausted || st.lineAdmin.sent >= st.lineAdmin.limit) && <p>โควต้าเดือนนี้หมดแล้ว แจ้งเตือนหยุดถึงสิ้นเดือน</p>}
            <p>เปิดเฉพาะรอบนี้ · ปิดเองเมื่อจบก๊วน</p>
          </>
        )}
      </div>

      <div className="wrap" style={{ paddingTop: 10 }}>
        {s.status !== "scheduled" && <Tabs tab={tab} onTab={setTab} />}
        {s.status !== "scheduled" && tab === "rank" && (
          <RankTab st={st} busy={busy} onFixWinner={(matchId, winner) => act({ type: "set_winner", matchId, winner })} onResetRank={helper ? undefined : () => act({ type: "rank_reset" })} />
        )}
        {(s.status === "scheduled" || tab === "queue") && (<>
        <div className="card row" onClick={helper ? undefined : () => setSheet("settings")} style={{ cursor: helper ? "default" : "pointer" }}>
          <div>
            <b>ค่าใช้จ่าย คนละ {baht(st.perPerson)} บาท</b>
            <p className="mut">ราคารวม {baht(Number(s.total_price))} ÷ {st.headcount} คน · คอร์ท {s.court_numbers.join(", ")}</p>
          </div>
          {!helper && <span className="pill">แก้ไข ✎</span>}
        </div>

        {s.status === "scheduled" && helper && <div className="card"><b>ยังไม่เริ่มก๊วน</b><p className="mut">ผู้จัดเริ่มก๊วนแล้ว ค่อยจัดคอร์ทได้</p></div>}
        {s.status === "scheduled" && !helper && <Setup st={st} act={act} busy={busy} self={self} onLevel={setLvEdit} />}

        {s.status !== "scheduled" && (
          <>
            {s.status === "live" &&
              st.courts.map((c) => {
                const m = c.match;
                return (
                  <CourtCard
                    key={c.courtNo}
                    court={c}
                    emptyText={<>คอร์ทว่าง<br /><span style={{ fontSize: 12 }}>{st.teams.some((t) => t.ready) ? "กดจัดคู่ เพื่อดึงทีมถัดไปที่พร้อม" : st.queue.filter((p) => !p.queuedTeams.length).length >= 4 ? "กดจัดคู่ เพื่อดึง 4 คนแรกจากคิว" : "รอผู้เล่นในคิวครบ 4 คน"}</span></>}
                    onTapPlayer={m ? (p) => setSheet({ edit: { matchId: m.id, out: p } }) : undefined}
                  >
                    {!m && (
                      <button className="btn" disabled={busy} onClick={() => act({ type: "deal", court: c.courtNo })}>จัดคู่</button>
                    )}
                    {m && !m.started && (
                      <>
                        <div className="row" style={{ margin: "8px 0" }}>
                          <p className="mut">{m.busy.length ? `⏳ ${busyHint(m.busy.map((b) => nameOf(st, b.playerId)))}` : "✎ แตะชื่อเพื่อสลับฝั่ง / เปลี่ยนคน"}</p>
                          <button className="x" style={{ fontSize: 12 }} disabled={busy} onClick={() => confirm(`เอาทีมนี้ออกจากคอร์ท ${c.label}? (กลับไปที่เดิมในคิว)`) && act({ type: "cancel_game", matchId: m.id })}>✕ ยกเลิก</button>
                        </div>
                        <div className="row" style={{ gap: 12 }}>
                          <button className="btn ok" style={{ flex: 1 }} disabled={busy || m.busy.length > 0} onClick={() => act({ type: "start_game", matchId: m.id })}>▶ เริ่มเกม</button>
                        </div>
                      </>
                    )}
                    {m && m.started && (
                      <button className="btn red" style={{ marginTop: 12 }} disabled={busy} onClick={() => setEndCourt(c.courtNo)}>จบเกม</button>
                    )}
                  </CourtCard>
                );
              })}

            {s.status === "live" && (
              <>
                <div className="h">คิวทีมรอ</div>
                <TeamQueueCard
                  teams={st.teams}
                  players={st.players}
                  busy={busy}
                  onAdd={() => setSheet({ team: null })}
                  onMove={(t, dir) => act({ type: "team_move", teamId: t.id, dir })}
                  onEdit={(t) => setSheet({ team: t })}
                  onDelete={(t) => confirm(`ลบทีมถัดไป #${t.no}? (คนที่ไม่อยู่ทีมอื่นกลับไปอยู่ในคิวปกติ)`) && act({ type: "team_delete", teamId: t.id })}
                />
                <div className="h">คิวผู้เล่น</div>
                <QueueCard queue={st.queue} onMenu={helper ? undefined : (p) => setSheet({ menu: p })} />
              </>
            )}

            {st.resting.length > 0 && (
              <div className="card">
                <b>ไม่พร้อม ({st.resting.length})</b>
                {st.resting.map((p) => (
                  <div className="q" key={p.id}>
                    <Lv level={p.level} /><span style={{ flex: 1 }}>{p.nickname}</span>
                    <span className="tagnr">{notReadyLabel(p.arrived)}</span>
                    {!helper && <button className="pill" disabled={busy} onClick={() => act({ type: "rest", spId: p.id, resting: false })}>✓ พร้อม</button>}
                  </div>
                ))}
              </div>
            )}

            <GamesCard players={st.players} />
            {!helper && <button className="btn ghost" style={{ marginBottom: 12 }} onClick={() => setSheet("players")}>👥 จัดการผู้เล่น / เพิ่มคน</button>}
            {helper ? null : s.status === "live" ? (
              <button className="btn red" disabled={busy} onClick={() => confirm("จบก๊วนวันนี้? เกมที่เล่นอยู่จะถูกนับว่าจบ") && act({ type: "end_session" })}>ปิดก๊วน</button>
            ) : (
              <button className="btn" disabled={busy} onClick={() => setSheet("reopen")}>เปิดก๊วนอีกครั้ง</button>
            )}
            <p className="mut" style={{ textAlign: "center", marginTop: 10 }}>เล่นไปแล้ว {st.gamesFinished} เกม</p>
          </>
        )}
        {!helper && <button
          className="btn sm warn"
          style={{ marginTop: 12 }}
          onClick={async () => {
            if (!confirm(`ลบก๊วน “${s.name}” และประวัติทั้งหมด?`)) return;
            await api(`/api/sessions/${sid}`, "DELETE").then(() => router.push("/home")).catch((e) => flash(e.message));
          }}
        >
          ลบก๊วนนี้
        </button>}
        </>)}
      </div>

      {sheet === "settings" && <SettingsSheet st={st} act={act} close={() => setSheet(null)} />}
      {sheet === "reopen" && <ReopenSheet st={st} act={act} close={() => setSheet(null)} />}
      {sheet === "players" && (
        <Sheet close={() => setSheet(null)} title="จัดการผู้เล่น">
          <Setup st={st} act={act} busy={busy} self={self} onLevel={setLvEdit} embedded />
        </Sheet>
      )}
      {lvEdit && (
        <LevelSheet
          p={lvEdit}
          levels={s.levels}
          busy={busy}
          close={() => setLvEdit(null)}
          onSave={async (level) => {
            if (await act({ type: "level", spId: lvEdit.id, level })) {
              setLvEdit(null);
              flash(`✓ ${lvEdit.nickname} → ${level}`);
            }
          }}
        />
      )}
      {sheet && typeof sheet === "object" && "edit" in sheet && (
        <EditSheet st={st} matchId={sheet.edit.matchId} out={sheet.edit.out} close={() => setSheet(null)} act={act} />
      )}
      {sheet && typeof sheet === "object" && "team" in sheet && (
        <ReserveSheet st={st} team={sheet.team} close={() => setSheet(null)} act={act} />
      )}
      {sheet && typeof sheet === "object" && "menu" in sheet && (
        <QueueMenu p={sheet.menu} busy={busy} close={() => setSheet(null)} act={act} />
      )}
      {endCourt !== null && st.courts.find((c) => c.courtNo === endCourt)?.match && (
        <ConfirmEnd
          court={st.courts.find((c) => c.courtNo === endCourt)!}
          teams={st.teams}
          nextAuto={st.nextAuto}
          players={st.players}
          busy={busy}
          onCancel={() => setEndCourt(null)}
          onConfirm={async (winner) => {
            const m = st.courts.find((c) => c.courtNo === endCourt)!.match!;
            setEndCourt(null);
            await act({ type: "end_match", matchId: m.id, winner });
          }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
      {!helper && <BottomNav active="live" liveHref={`/sessions/${sid}`} />}
    </LevelsProvider>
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

/** เปลี่ยนระดับ: pick one level from this ก๊วน's list, then save. */
function LevelSheet({ p, levels, busy, onSave, close }: { p: SessionPlayerView; levels: string[]; busy: boolean; onSave: (l: string) => void; close: () => void }) {
  const [lv, setLv] = useState<string | null>(p.level);
  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="grab" />
        <h2 className="sheet-h">เปลี่ยนระดับ</h2>
        <p className="sheet-sub">ใช้ตอนจัดคู่ · ไม่กระทบสถิติแรงค์</p>
        <div className="edit-who">
          <Lv level={p.level} />
          <div><div className="nm">{p.nickname}</div><div className="mut">{p.level ? `ระดับปัจจุบัน · ${p.level} (${p.points})` : "ยังไม่มีระดับ · ยังไม่ถูกจัดลงคอร์ท"}</div></div>
        </div>
        <label className="f" style={{ marginTop: 0 }}>เลือกระดับใหม่</label>
        <div style={{ margin: "10px 0" }}><LevelPicker levels={levels} value={lv} onChange={setLv} legend={false} /></div>
        <p className="mut" style={{ margin: "8px 0 14px" }}>มือใหม่ → เก่งสุด{lv && <> · ตอนนี้เลือก <b style={{ color: "var(--ink)" }}>{lv}</b></>}</p>
        <button className="btn" style={{ marginBottom: 8 }} disabled={busy || !lv || lv === p.level} onClick={() => lv && onSave(lv)}>✓ บันทึก{lv ? ` · ${lv}` : ""}</button>
        <button className="btn ghost" onClick={close}>ยกเลิก</button>
      </div>
    </div>
  );
}

function Setup({ st, act, busy, self, onLevel, embedded }: { st: SessionState; act: Act; busy: boolean; self: OrganizerSelf | null; onLevel: (p: SessionPlayerView) => void; embedded?: boolean }) {
  const [name, setName] = useState("");
  const [level, setLevel] = useState<string | null>(null);
  const [grantId, setGrantId] = useState<string | null>(null); // 🛠 ผู้ช่วย sheet for this session player
  const grantP = grantId ? st.players.find((p) => p.id === grantId) ?? null : null;
  const [meMode, setMeMode] = useState(false); // ลงเล่น: the organizer adds themself (linked to their LINE login)
  // offered on the organizer's own ก๊วน while they have no row in it (a removed organizer uses กลับมา like anyone)
  const showSelf = !!self && !(self.playerId && st.players.some((p) => p.playerId === self.playerId));
  function setMe(on: boolean) {
    setMeMode(on);
    setName(on && self ? self.name : "");
    setLevel(null);
  }
  async function add() {
    if (!name.trim() || !level) return;
    if (await act(meMode ? { type: "add_self", nickname: name, level } : { type: "add", nickname: name, level })) {
      setName("");
      setLevel(null);
      setMeMode(false);
    }
  }
  const ready = st.players.filter((p) => p.status === "waiting").length;
  const notReady = st.players.filter((p) => p.status === "resting").length;
  return (
    <>
      <div className="card">
        <b>เพิ่มผู้เล่น</b>
        {showSelf && self && (
          <button type="button" className={`me-row${meMode ? " on" : ""}`} disabled={busy} onClick={() => setMe(!meMode)}>
            <Av name={self.name || "?"} src={self.picture} />
            <b className="nm">{self.name}</b>
            <span className="go">{meMode ? "✕ ยกเลิก" : "＋ ลงเล่น"}</span>
          </button>
        )}
        {showSelf && !meMode && <div className="or">หรือเพิ่มคนอื่น</div>}
        <div className="name-me">
          {meMode && self && <Av name={name || "?"} src={self.picture} />}
          <input className="inp" placeholder="ชื่อเล่น เช่น บอล" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        </div>
        <LevelPicker levels={st.session.levels} value={level} onChange={setLevel} />
        <button className="btn sm" style={{ marginTop: 10 }} disabled={busy || !name.trim() || !level} onClick={add}>{meMode && level ? `＋ เพิ่ม · ${level}` : "＋ เพิ่ม"}</button>
      </div>
      <div className="card">
        <div className="row">
          <b>รายชื่อในก๊วน ({st.players.length})</b>
          <span className="mut">พร้อม {ready} · ไม่พร้อม {notReady}</span>
        </div>
        <p className="mut" style={{ marginTop: 4 }}>แตะป้ายระดับเพื่อเปลี่ยนระดับ · แตะสถานะเพื่อสลับ พร้อม/ไม่พร้อม · แตะชื่อเพื่อให้สิทธิ์ผู้ช่วย</p>
        {st.players.map((p) => (
          <div className="q" key={p.id} style={p.status === "left" ? { opacity: 0.5 } : undefined}>
            <Av name={p.nickname} src={p.pictureUrl} />
            <button style={{ background: "none", border: 0 }} disabled={busy} onClick={() => onLevel(p)} aria-label={`เปลี่ยนระดับ ${p.nickname}`}><Lv level={p.level} /></button>
            {p.lineLinked && p.status !== "left" ? (
              <button type="button" className="nm-btn" disabled={busy} onClick={() => setGrantId(p.id)}>{p.nickname}{p.helper && <span className="helper-tag">🛠 ผู้ช่วย</span>}</button>
            ) : (
              <span style={{ flex: 1 }}>{p.nickname}</span>
            )}
            {p.status === "waiting" || p.status === "resting" ? (
              <button type="button" className={`stat-pill ${p.status === "waiting" ? "ok" : "no"}`} disabled={busy} onClick={() => act({ type: "rest", spId: p.id, resting: p.status === "waiting" })}>
                <span className="d" />{p.status === "waiting" ? "พร้อม" : notReadyLabel(p.arrived)}
              </button>
            ) : (
              p.status === "playing" && onCourtLabel(st.courts, p.playerId) === "รอเริ่ม" ? <span className="st-wait">รอเริ่ม</span> : <span className="mut">{p.status === "playing" ? "กำลังเล่น" : HOME_LABEL}</span>
            )}
            {p.status === "left" ? (
              <button className="pill" disabled={busy} onClick={() => act({ type: "rejoin", spId: p.id })}>กลับมา</button>
            ) : (
              p.status !== "playing" && (
                <button className="del-btn" disabled={busy} aria-label={`ลบ ${p.nickname}`} onClick={() => (p.gamesPlayed === 0 || confirm(`${p.nickname} กลับบ้านแล้ว? (ยังนับรวมในค่าใช้จ่าย)`)) && act({ type: "remove", spId: p.id })}>ลบ</button>
              )
            )}
          </div>
        ))}
      </div>
      {grantP && <HelperSheet p={grantP} busy={busy} act={act} close={() => setGrantId(null)} />}
      {!embedded && (
        <button className="btn" disabled={busy || st.players.length < 4} onClick={() => act({ type: "start" })}>
          {st.players.length < 4 ? "ต้องมีผู้เล่นอย่างน้อย 4 คน" : "เริ่มก๊วน 🏸"}
        </button>
      )}
    </>
  );
}

/** 🛠 ผู้ช่วยผู้จัด: let a LINE-linked member run this ก๊วน's courts from the share page (/s/[code]/manage). */
function HelperSheet({ p, busy, act, close }: { p: SessionPlayerView; busy: boolean; act: Act; close: () => void }) {
  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="grab" />
        <h2 className="sheet-h">{p.nickname}</h2>
        <p className="sheet-sub">เข้า LINE แล้ว · ใช้สิทธิ์ได้ทันทีที่หน้าแชร์</p>
        <button type="button" className="helper-tgl" disabled={busy} aria-pressed={p.helper} onClick={() => act({ type: "helper", spId: p.id, on: !p.helper })}>
          <span className="t"><b>🛠 ผู้ช่วยผู้จัด</b><span className="mut">ช่วยจัดคอร์ทในก๊วนนี้</span></span>
          <span className={`sw${p.helper ? " on" : ""}`} />
        </button>
        <p className="mut" style={{ margin: 0 }}>ทำได้</p>
        <ul className="ok-list"><li>เริ่มเกม · จบเกม · เลือกทีมที่ชนะ</li><li>จัดทีมรอ · สลับคน · ลงคอร์ท</li></ul>
        <p className="mut" style={{ margin: 0 }}>ทำไม่ได้</p>
        <ul className="no-list"><li>ลบก๊วน · ปิด/เปิดก๊วน · ตั้งค่าก๊วน</li><li>เพิ่ม/ลบผู้เล่น · เปลี่ยนระดับ · ให้สิทธิ์คนอื่น</li></ul>
        <button className="btn ghost" onClick={close}>ปิด</button>
      </div>
    </div>
  );
}

/** เปิดก๊วนอีกครั้ง: pick the new date/times (default today, previous times); เลิก must still be ahead. */
function ReopenSheet({ st, act, close }: { st: SessionState; act: Act; close: () => void }) {
  const s = st.session;
  const [f, setF] = useState({ play_date: bangkokToday(), start_time: s.start_time?.slice(0, 5) ?? "", end_time: s.end_time?.slice(0, 5) ?? "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const [openedAt] = useState(() => Date.now()); // checked again on the server at confirm time
  const err = reopenError(f.play_date, f.end_time, openedAt);
  return (
    <Sheet title="เปิดก๊วนอีกครั้ง" close={close}>
      <label className="f">วันที่</label>
      <input className="inp" type="date" value={f.play_date} onChange={set("play_date")} />
      <div className="row">
        <div style={{ flex: 1 }}><label className="f">เวลาเริ่ม</label><input className="inp" type="time" value={f.start_time} onChange={set("start_time")} /></div>
        <div style={{ flex: 1 }}><label className="f">เวลาเลิก</label><input className={`inp${err ? " bad" : ""}`} type="time" value={f.end_time} onChange={set("end_time")} /></div>
      </div>
      {err && <p className="hint-bad">⚠ {err}</p>}
      <button className="btn" style={{ marginTop: 14 }} disabled={!!err} onClick={async () => (await act({ type: "reopen", ...f })) && close()}>เปิดก๊วน</button>
    </Sheet>
  );
}

function SettingsSheet({ st, act, close }: { st: SessionState; act: Act; close: () => void }) {
  const s = st.session;
  const [f, setF] = useState({ name: s.name, location: s.location ?? "", play_date: s.play_date, start_time: s.start_time?.slice(0, 5) ?? "", end_time: s.end_time?.slice(0, 5) ?? "", total_price: String(s.total_price) });
  const [nums, setNums] = useState(s.court_numbers.map(String));
  // real court numbers that have a game (playing or รอเริ่ม): locked in the editor, the server refuses removing them
  const playing = new Set(st.courts.filter((c) => c.match).map((c) => c.courtNo));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title="ตั้งค่าก๊วน" close={close}>
      <label className="f">ราคารวม (บาท)</label>
      <input className="inp" inputMode="decimal" value={f.total_price} onChange={set("total_price")} />
      <p className="mut" style={{ marginTop: 4 }}>หารเท่ากัน {st.headcount} คน</p>
      <div style={{ marginTop: 12 }}>
        <CourtNumbersEditor value={nums} onChange={setNums} playing={playing} />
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
      <button className="btn" style={{ marginTop: 14 }} disabled={!courtNumbersValid(nums)} onClick={async () => (await act({ type: "settings", patch: { ...f, court_numbers: nums, total_price: Number(f.total_price || 0) } })) && close()}>บันทึก</button>
    </Sheet>
  );
}

/** แก้คู่: tap a name on a รอเริ่ม court -> switch sides with someone, or replace with someone from the queue. */
function EditSheet({ st, matchId, out, act, close }: { st: SessionState; matchId: string; out: SessionPlayerView; act: Act; close: () => void }) {
  const [mode, setMode] = useState<"side" | "queue">("queue");
  const court = st.courts.find((c) => c.match?.id === matchId);
  if (!court?.match) return null;
  const { teamA, teamB } = court.match;
  const inA = teamA.some((p) => p.playerId === out.playerId);
  const mine = inA ? teamA : teamB;
  const other = inA ? teamB : teamA;
  const mate = mine.find((p) => p.playerId !== out.playerId);
  const candidates = [...st.queue, ...st.resting];
  const go = async (inPlayerId: string) => (await act({ type: "swap", matchId, outPlayerId: out.playerId, inPlayerId })) && close();
  const pt = (p: SessionPlayerView | undefined) => p?.points ?? 0;
  const myPts = teamPoints(mine) - pt(out);
  const otherPts = teamPoints(other);
  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <b style={{ fontSize: 18 }}>แก้คู่ · คอร์ท {court.label}</b>
        <p className="mut" style={{ margin: "4px 0 12px" }}>เลือกแล้ว: <Lv level={out.level} /> <b>{out.nickname}</b> (ทีม {inA ? "A" : "B"})</p>

        <button className={`opt${mode === "side" ? " on" : ""}`} onClick={() => setMode("side")}>
          ⇄ สลับฝั่ง <span className="mut" style={{ fontFamily: "var(--font-sarabun)" }}>ย้าย{out.nickname}ไปทีม {inA ? "B" : "A"} แลกกับคนที่เลือก</span>
        </button>
        {mode === "side" && (
          <div className="opt-list">
            {other.map((p) => (
              <button className="q pick" key={p.playerId} onClick={() => go(p.playerId)}>
                <Lv level={p.level} /><span style={{ flex: 1 }}>{p.nickname}</span>
                <span className="mut">{mate?.nickname} + {p.nickname} = {pt(mate) + pt(p)} · อีกทีม {otherPts - pt(p) + pt(out)}</span>
                <span className="pill">เลือก</span>
              </button>
            ))}
          </div>
        )}

        <button className={`opt${mode === "queue" ? " on" : ""}`} onClick={() => setMode("queue")}>👥 เปลี่ยนเป็นคนในคิว</button>
        {mode === "queue" && (
          <div className="opt-list">
            {candidates.length === 0 && <p className="mut" style={{ padding: "10px 0" }}>ไม่มีคนรอคิว</p>}
            {candidates.map((p) => (
              <button className="q pick" key={p.playerId} onClick={() => go(p.playerId)}>
                <Lv level={p.level} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  {p.nickname}
                  <span className="mut" style={{ display: "block" }}>
                    {p.status === "resting" ? `${notReadyLabel(p.arrived)} · ` : p.queuedTeams.length ? `📌 ทีมถัดไป #${p.queuedTeams.map((id) => st.teams.find((t) => t.id === id)?.no ?? "?").join(", #")} · ` : ""}
                    ทีม {inA ? "A" : "B"} = {myPts + pt(p)} แต้ม · อีกทีม {otherPts}
                  </span>
                </span>
                <span className="pill">เลือก</span>
              </button>
            ))}
          </div>
        )}
        <p className="mut" style={{ marginBottom: 10 }}>ตอนนี้: ทีม A {teamPoints(teamA)} แต้ม · ทีม B {teamPoints(teamB)} แต้ม</p>
        <button className="btn ghost" onClick={close}>ยกเลิก</button>
      </div>
    </div>
  );
}

/**
 * + จัดทีมรอ / ✎ แก้ไข: pick 4 from the queue or from people on a court (even if already in other waiting teams)
 * into slots A1, A2, B1, B2; tap a name in a slot to move it to the other side. Save keeps these pairs, or
 * ⚖️ ให้ระบบแบ่ง lets the server split them into balanced teams.
 */
function ReserveSheet({ st, team, act, close }: { st: SessionState; team: QueueTeamView | null; act: Act; close: () => void }) {
  const [slots, setSlots] = useState<Slots>(() => slotsFrom(team));
  const pick = picked(slots);
  const groups = reservableGroups(st.queue, st.courts);
  const total = groups.reduce((a, g) => a + g.players.length, 0);
  const byId = (id: string | null) => (id ? st.players.find((p) => p.playerId === id) : undefined);
  /** "#1, #3": the player's other waiting teams (not the one being edited) */
  const otherTeams = (p: SessionPlayerView) =>
    p.queuedTeams.filter((id) => id !== team?.id).map((id) => `#${st.teams.find((t) => t.id === id)?.no ?? "?"}`).join(", ");
  const save = async (withSides: boolean) => {
    const base = { type: "team_save", teamId: team?.id ?? null, playerIds: pick };
    if (await act(withSides ? { ...base, ...sidesOf(slots) } : base)) close();
  };
  const side = (s: "a" | "b") => {
    const ids = s === "a" ? slots.slice(0, 2) : slots.slice(2);
    const ps = ids.map(byId);
    return (
      <div className={`wpair ${s}`}>
        <div className="tl">ทีม {s === "a" ? "A" : "B"}</div>
        {ps.map((p, i) =>
          p ? (
            <button
              className="pline mv"
              key={p.playerId}
              aria-label={`${p.nickname} แตะเพื่อย้ายไปทีม ${s === "a" ? "B" : "A"}`}
              onClick={() => setSlots((x) => moveSide(x, p.playerId))}
            >
              <Lv level={p.level} /><span className="nm">{p.nickname}</span><span className="mut">⇄</span>
            </button>
          ) : (
            <span className="pline mut" key={`e${i}`}>— ว่าง —</span>
          ),
        )}
        <div className="psum">พลัง {teamPoints(ps.filter((p): p is SessionPlayerView => !!p))} แต้ม</div>
      </div>
    );
  };
  return (
    <Sheet title={team ? `แก้ไขทีมถัดไป #${team.no}` : "จัดทีมรอ"} close={close}>
      <p className="mut">เลือก 4 คนจากคิวหรือในคอร์ท (อยู่หลายทีมรอได้){team ? "" : " · ต่อท้ายคิวทีมรอ"}</p>
      <p className="mut" style={{ marginBottom: 8 }}>แตะชื่อในช่องเพื่อย้ายฝั่ง หรือ ⚖️ ให้ระบบแบ่งให้แต้มใกล้กัน</p>
      <p style={{ marginBottom: 6 }}><b>เลือกแล้ว {pick.length}/4</b></p>
      <div className="wpairs" style={{ marginBottom: 8 }}>
        {side("a")}
        <div className="wvs">VS</div>
        {side("b")}
      </div>
      {total < 4 && <p className="err">คนที่เลือกได้ไม่ถึง 4 คน</p>}
      <div className="pick-list">
        {groups.map((g) =>
          g.players.length === 0 ? null : (
            <div key={g.label}>
              <p className="mut" style={{ fontWeight: 700, margin: "8px 0 2px" }}>{g.label}</p>
              {g.players.map((p) => (
                <button className={`q pick${pick.includes(p.playerId) ? " on" : ""}`} key={p.playerId} onClick={() => setSlots((x) => toggleSlot(x, p.playerId))}>
                  <Lv level={p.level} /><span style={{ flex: 1 }}>{p.nickname}</span>
                  <span className="mut">เล่น {p.gamesPlayed} เกม{otherTeams(p) ? ` · อยู่ทีม ${otherTeams(p)}` : ""}</span>
                  <span className="pill" style={pick.includes(p.playerId) ? undefined : { background: "#fff" }}>{pick.includes(p.playerId) ? "✓" : "เลือก"}</span>
                </button>
              ))}
            </div>
          ),
        )}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn" style={{ flex: 1 }} disabled={pick.length !== 4} onClick={() => save(true)}>
          {team ? `บันทึกทีมถัดไป #${team.no} ตามคู่นี้` : "บันทึกตามคู่นี้"}
        </button>
        <button className="btn ghost" style={{ flex: 1 }} disabled={pick.length !== 4} onClick={() => save(false)}>⚖️ ให้ระบบแบ่ง</button>
      </div>
    </Sheet>
  );
}

/** Long-press / ⋯ menu on a queue name. */
function QueueMenu({ p, busy, act, close }: { p: SessionPlayerView; busy: boolean; act: Act; close: () => void }) {
  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <p style={{ marginBottom: 12 }}><Lv level={p.level} /> <b style={{ fontSize: 18 }}>{p.nickname}</b> <span className="mut">เล่น {p.gamesPlayed} เกม{p.queuedTeams.length ? " · อยู่ในทีมรอ" : ""}</span></p>
        <button className="opt" disabled={busy} onClick={async () => (await act({ type: "rest", spId: p.id, resting: true })) && close()}>😴 ไม่พร้อม (พัก) <span className="mut" style={{ fontFamily: "var(--font-sarabun)" }}>ออกจากคิวชั่วคราว{p.queuedTeams.length ? " และออกจากทุกทีมรอ" : ""}</span></button>
        <button
          className="opt"
          disabled={busy}
          onClick={async () => {
            if (p.gamesPlayed > 0 && !confirm(`${p.nickname} กลับบ้านแล้ว? (ยังนับรวมในค่าใช้จ่าย)`)) return;
            if (await act({ type: "remove", spId: p.id })) close();
          }}
        >
          ✕ เอาออก <span className="mut" style={{ fontFamily: "var(--font-sarabun)" }}>{p.gamesPlayed > 0 ? "กลับบ้านแล้ว (ยังหารค่าใช้จ่าย)" : "ลบออกจากก๊วน"}</span>
        </button>
        <button className="btn ghost" onClick={close}>ยกเลิก</button>
      </div>
    </div>
  );
}
