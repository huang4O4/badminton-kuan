"use client";
import { useRef, useState } from "react";
import { nextUpText } from "@/lib/next-up";
import { skipLabel } from "@/lib/reservations";
import type { CourtView, QueueTeamView, SessionPlayerView } from "@/lib/types";
import { Av, Lv } from "./ui";

export const teamPoints = (players: SessionPlayerView[]) => players.reduce((a, p) => a + (p.points ?? 0), 0);

/** Long-press (~0.5 s) handler props; a normal tap does nothing so scrolling stays safe. */
export function useLongPress(onLong: () => void, ms = 500) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const clear = () => {
    if (t.current) clearTimeout(t.current);
    t.current = null;
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      start.current = { x: e.clientX, y: e.clientY };
      clear();
      t.current = setTimeout(() => {
        t.current = null;
        onLong();
      }, ms);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clear();
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}

type Busy = { playerId: string; courtNo: number }[];

/** "คุณ" tag next to the viewer's own name (share page only: given `meId`). */
function MeTag() {
  return <span className="me-tag">คุณ</span>;
}

/** "ยังเล่นคอร์ท N" next to a name that is still in a game on another court. */
function BusyTag({ playerId, busy }: { playerId: string; busy?: Busy }) {
  const b = busy?.find((x) => x.playerId === playerId);
  return b ? <span className="busy-tag">ยังเล่นคอร์ท {b.courtNo}</span> : null;
}

function Team({ label, side, players, slots = 2, onTap, onView, selected, busy, meId }: { label: string; side: "a" | "b"; players: SessionPlayerView[]; slots?: number; onTap?: (p: SessionPlayerView) => void; onView?: (p: SessionPlayerView) => void; selected?: string | null; busy?: Busy; meId?: string }) {
  const empty = Math.max(0, slots - players.length);
  return (
    <div className={`team ${side}`}>
      <div className="tl">{label}</div>
      {players.map((p) =>
        onTap ? (
          <button key={p.playerId} className={`pl${selected === p.playerId ? " sel" : ""}${meId && p.playerId === meId ? " is-me" : ""}`} onClick={() => onTap(p)}>
            <span className="nm"><Av name={p.nickname} src={p.pictureUrl} />{p.nickname}{meId && p.playerId === meId && <MeTag />}</span>
            <span className="rt"><BusyTag playerId={p.playerId} busy={busy} /><Lv level={p.level} /><span className="edit">✎</span></span>
          </button>
        ) : onView ? (
          <button type="button" key={p.playerId} className={`pl view${meId && p.playerId === meId ? " is-me" : ""}`} aria-label={`ดูข้อมูล ${p.nickname}`} onClick={() => onView(p)}>
            <span className="nm"><Av name={p.nickname} src={p.pictureUrl} />{p.nickname}{meId && p.playerId === meId && <MeTag />}</span>
            <span className="rt"><BusyTag playerId={p.playerId} busy={busy} /><Lv level={p.level} /><span className="chev" aria-hidden="true">›</span></span>
          </button>
        ) : (
          <div key={p.playerId} className={`pl${meId && p.playerId === meId ? " is-me" : ""}`}><span className="nm"><Av name={p.nickname} src={p.pictureUrl} />{p.nickname}{meId && p.playerId === meId && <MeTag />}</span><span className="rt"><BusyTag playerId={p.playerId} busy={busy} /><Lv level={p.level} /></span></div>
        ),
      )}
      {Array.from({ length: empty }, (_, i) => (
        <div key={`e${i}`} className="pl mut">— ว่าง —</div>
      ))}
      <div className="sum">พลัง {teamPoints(players)} แต้ม</div>
    </div>
  );
}

export function Teams({ teamA, teamB, onTap, onView, selected, busy, meId }: { teamA: SessionPlayerView[]; teamB: SessionPlayerView[]; onTap?: (p: SessionPlayerView) => void; onView?: (p: SessionPlayerView) => void; selected?: string | null; busy?: Busy; meId?: string }) {
  return (
    <div className="teams">
      <Team label="ทีม A" side="a" players={teamA} onTap={onTap} onView={onView} selected={selected} busy={busy} meId={meId} />
      <div className="vsw"><span className="vs">VS</span></div>
      <Team label="ทีม B" side="b" players={teamB} onTap={onTap} onView={onView} selected={selected} busy={busy} meId={meId} />
    </div>
  );
}

export function StateBadge({ court }: { court: CourtView }) {
  if (!court.match) return <span className="st idle">ว่าง</span>;
  if (!court.match.started) return <span className="st wait">รอเริ่ม</span>;
  return <span className="st play">🏸 กำลังเล่น</span>;
}

/**
 * One court. ว่าง / รอเริ่ม / กำลังเล่น. Names are tappable (✎) only while waiting to start and only when `onTapPlayer`
 * is given (organizer). `onViewPlayer` (share page) makes names tappable to view a player's info, in any state; ✎
 * editing wins where both apply. Buttons come in as children.
 */
export function CourtCard({ court, onTapPlayer, onViewPlayer, emptyText, children, meId }: { court: CourtView; onTapPlayer?: (p: SessionPlayerView) => void; onViewPlayer?: (p: SessionPlayerView) => void; emptyText: React.ReactNode; children?: React.ReactNode; meId?: string }) {
  const m = court.match;
  const tone = !m ? "" : m.started ? " play" : " wait";
  return (
    <div className="card">
      <div className="court-head">
        <div className="court-id">
          <div className={`court-no${tone}`}>{court.label}</div>
          <div><div className="lab">COURT</div><div className="name">คอร์ท {court.label}</div></div>
        </div>
        <StateBadge court={court} />
      </div>
      {m ? <Teams teamA={m.teamA} teamB={m.teamB} onTap={!m.started ? onTapPlayer : undefined} onView={onViewPlayer} busy={m.busy} meId={meId} /> : <div className="empty">{emptyText}</div>}
      {children}
    </div>
  );
}

function PairBox({ side, players, meId }: { side: "a" | "b"; players: SessionPlayerView[]; meId?: string }) {
  return (
    <div className={`wpair ${side}`}>
      <div className="tl">ทีม {side === "a" ? "A" : "B"}</div>
      {players.map((p) => (
        <span className={`pline${meId && p.playerId === meId ? " is-me" : ""}`} key={p.playerId}><Lv level={p.level} /><span className="nm">{p.nickname}</span>{meId && p.playerId === meId && <MeTag />}</span>
      ))}
      {Array.from({ length: Math.max(0, 2 - players.length) }, (_, i) => <span className="pline mut" key={`e${i}`}>— ว่าง —</span>)}
      <div className="psum">พลัง {teamPoints(players)}</div>
    </div>
  );
}

/**
 * Shared waiting-team queue: ทีมถัดไป #1, #2 ... The first team whose 4 are free goes on the next free court; a
 * team with someone still on court is skipped (keeps its place). Buttons only for the organizer.
 */
export function TeamQueueCard({ teams, players, busy, onAdd, onMove, onEdit, onDelete, meId }: { teams: QueueTeamView[]; players: SessionPlayerView[]; busy?: boolean; onAdd?: () => void; onMove?: (t: QueueTeamView, dir: -1 | 1) => void; onEdit?: (t: QueueTeamView) => void; onDelete?: (t: QueueTeamView) => void; meId?: string }) {
  const nameOf = (id: string) => players.find((p) => p.playerId === id)?.nickname ?? "?";
  if (!onAdd && teams.length === 0) return null;
  return (
    <div className="card" style={{ paddingTop: 12 }}>
      <div className="row" style={{ marginBottom: 10 }}>
        <div>
          <b className="wq-title" style={{ fontSize: 15 }}>ทีมถัดไป</b>
          <p className="mut">เรียงลำดับ · คอร์ทว่าง → ดึงทีมที่พร้อม</p>
        </div>
        {onAdd && <button className="btn sm ghost" style={{ width: "auto", padding: "0 12px", flex: "none" }} disabled={busy} onClick={onAdd}>＋ จัดทีมรอ</button>}
      </div>
      {teams.length > 0 && (
        <div className="wlist">
          {teams.map((t, i) => {
            const n = t.teamA.length + t.teamB.length;
            return (
              <div key={t.id} className={`witem ${t.ready ? "is-ready" : "is-skip"}`}>
                <div className="witem-head">
                  <span className="ord">{t.no}</span>
                  <span className="wtitle">ทีมถัดไป #{t.no}</span>
                  {t.ready ? <span className="tag-ready">พร้อม</span> : <span className="tag-skip">{skipLabel(t.busy.map((b) => ({ name: nameOf(b.playerId), courtNo: b.courtNo })))}</span>}
                </div>
                <div className="wbody">
                  <div className="wpairs">
                    <PairBox side="a" players={t.teamA} meId={meId} />
                    <div className="wvs">VS</div>
                    <PairBox side="b" players={t.teamB} meId={meId} />
                  </div>
                </div>
                <p className="wnote">
                  {!t.ready ? `ข้ามชั่วคราว · คงลำดับที่ ${t.no}` : n < 4 ? `ขาด ${4 - n} คน · ตอนลงคอร์ท ระบบเติมจากคิวให้` : "4 คนว่างครบ · พร้อมลงคอร์ทว่างถัดไป"}
                </p>
                {onMove && onEdit && onDelete && (
                  <div className="wactions">
                    <button className="iconbtn" aria-label="เลื่อนขึ้น" disabled={busy || i === 0} onClick={() => onMove(t, -1)}>▲ ขึ้น</button>
                    <button className="iconbtn" aria-label="เลื่อนลง" disabled={busy || i === teams.length - 1} onClick={() => onMove(t, 1)}>▼ ลง</button>
                    <button className="btn sm ghost" style={{ flex: 1 }} disabled={busy} onClick={() => onEdit(t)}>✎ แก้ไข</button>
                    <button className="btn sm warn del" disabled={busy} onClick={() => onDelete(t)}>ลบ</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="hint">{teams.length ? "ถ้าไม่มีทีมที่พร้อม · ระบบจัดจากคิวผู้เล่นอัตโนมัติ" : "ยังไม่มีทีมรอ · ระบบจัดจากคิวผู้เล่นอัตโนมัติ"}</div>
    </div>
  );
}

function QueueRow({ p, i, onMenu, me }: { p: SessionPlayerView; i: number; onMenu?: (p: SessionPlayerView) => void; me?: boolean }) {
  const lp = useLongPress(() => onMenu?.(p));
  return (
    <div className={`q${me ? " is-me" : ""}`} {...(onMenu ? lp : {})} style={onMenu ? { userSelect: "none", WebkitUserSelect: "none" } : undefined}>
      <i>{i}</i>
      <Av name={p.nickname} src={p.pictureUrl} />
      <Lv level={p.level} />
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{p.nickname}</span>
      {me && <MeTag />}
      <span className="mut">เล่น {p.gamesPlayed} เกม</span>
      {onMenu && (
        <button className="x" style={{ color: "var(--muted)" }} aria-label="เมนู" onClick={() => onMenu(p)}>⋯</button>
      )}
    </div>
  );
}

/** Player queue: people waiting who are not lined up in a waiting team, in pick order. */
export function QueueCard({ queue, onMenu, meId }: { queue: SessionPlayerView[]; onMenu?: (p: SessionPlayerView) => void; meId?: string }) {
  const free = queue.filter((p) => !p.queuedTeams.length);
  return (
    <div className="card">
      <div className="row"><b>ว่างรอ ({free.length})</b><span className="mut">ยังไม่ถูกจัดเข้าทีมรอ · เกมน้อยขึ้นก่อน</span></div>
      {free.length === 0 && <p className="mut" style={{ padding: "8px 0" }}>ไม่มีคนรอคิว</p>}
      {free.map((p, i) => <QueueRow key={p.id} p={p} i={i + 1} onMenu={onMenu} me={!!meId && p.playerId === meId} />)}
      {onMenu && queue.length > 0 && <div className="hint">👆 กดค้างที่ชื่อ (หรือแตะ ⋯) เพื่อ 😴 ไม่พร้อม (พัก) หรือ ✕ เอาออก</div>}
    </div>
  );
}

/** One tappable team in the "ใครชนะ?" dialog. */
export function PickTeam({ label, players, selected, onPick }: { label: string; players: SessionPlayerView[]; selected: boolean; onPick: () => void }) {
  return (
    <button type="button" className={`pick-team${selected ? " sel" : ""}`} aria-pressed={selected} onClick={onPick}>
      <div className="tl">{label}{selected ? " · ผู้ชนะ" : ""}</div>
      {players.map((p) => (
        <div className="pl" key={p.playerId}><span className="nm">{p.nickname}</span><span className="rt"><Lv level={p.level} /></span></div>
      ))}
    </button>
  );
}

/** จบเกม → "ใครชนะ?": pick the winning team (required), then confirm. Names who comes in next. */
export function ConfirmEnd({ court, teams, nextAuto, players, busy, subtitle, onCancel, onConfirm }: { court: CourtView; teams: QueueTeamView[]; nextAuto: string[]; players: SessionPlayerView[]; busy?: boolean; subtitle?: string; onCancel: () => void; onConfirm: (winner: "A" | "B") => void }) {
  const [winner, setWinner] = useState<"A" | "B" | null>(null);
  if (!court.match) return null;
  return (
    <div className="sheet-bg" onClick={onCancel}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="grab" />
        <h2 className="sheet-h">ใครชนะ?</h2>
        <p className="sheet-sub">คอร์ท {court.label} · {subtitle ?? "แตะเลือกทีมที่ชนะ"}</p>
        <div className="wpick">
          <PickTeam label="ทีม A" players={court.match.teamA} selected={winner === "A"} onPick={() => setWinner("A")} />
          <div className="pick-vs">VS</div>
          <PickTeam label="ทีม B" players={court.match.teamB} selected={winner === "B"} onPick={() => setWinner("B")} />
        </div>
        <p className="mut" style={{ marginBottom: 12 }}>4 คนนี้กลับไปต่อคิว · {nextUpText(court, teams, nextAuto, players)}</p>
        <button className="btn" disabled={busy || !winner} onClick={() => winner && onConfirm(winner)}>✓ ยืนยันผล{winner ? ` · ทีม ${winner} ชนะ` : ""}</button>
        {!winner && <p className="mut" style={{ textAlign: "center", marginTop: 6 }}>เลือกทีมที่ชนะก่อน แล้วค่อยกดยืนยัน</p>}
        <button className="btn ghost" style={{ marginTop: 10 }} onClick={onCancel}>ยกเลิก</button>
      </div>
    </div>
  );
}

/** One row per player: fewest games first (who should play next), players who left last and faded. */
export function GamesCard({ players, meId }: { players: SessionPlayerView[]; meId?: string }) {
  const rows = [...players].sort((a, b) => Number(a.status === "left") - Number(b.status === "left") || a.gamesPlayed - b.gamesPlayed || a.nickname.localeCompare(b.nickname, "th"));
  return (
    <div className="card">
      <b>จำนวนเกมของแต่ละคน</b>
      <div className="glist">
        {rows.map((p) => (
          <div className={`grow${p.status === "left" ? " gone" : ""}${meId && p.playerId === meId ? " is-me" : ""}`} key={p.id}>
            <Av name={p.nickname} src={p.pictureUrl} />
            <span className="gname">{p.nickname}</span>
            {meId && p.playerId === meId && <MeTag />}
            {p.status === "playing" && <span className="gtag">เล่นอยู่</span>}
            {p.status === "left" && <span className="gtag">ออกแล้ว</span>}
            <span className="gnum"><b>{p.gamesPlayed}</b> เกม</span>
          </div>
        ))}
      </div>
    </div>
  );
}
