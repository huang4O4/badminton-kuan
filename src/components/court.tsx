"use client";
import { useEffect, useRef, useState } from "react";
import { LEVEL_POINTS } from "@/lib/levels";
import { nextUpText } from "@/lib/next-up";
import type { CourtView, SessionPlayerView } from "@/lib/types";
import { Lv } from "./ui";

/** Ticking clock corrected for server/client skew. */
export function useNow(serverTime: string) {
  // Start from serverTime on both server and client so the first render matches (no hydration mismatch),
  // then tick on the client, corrected for clock skew.
  const [now, setNow] = useState(() => new Date(serverTime).getTime());
  useEffect(() => {
    const skew = new Date(serverTime).getTime() - Date.now();
    const tick = () => setNow(Date.now() + skew);
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [serverTime]);
  return now;
}

export const waitMin = (iso: string, now: number) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
export const teamPoints = (players: SessionPlayerView[]) => players.reduce((a, p) => a + LEVEL_POINTS[p.level], 0);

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

/** "ยังเล่นคอร์ท N" next to a name that is still in a game on another court. */
function BusyTag({ playerId, busy }: { playerId: string; busy?: Busy }) {
  const b = busy?.find((x) => x.playerId === playerId);
  return b ? <span className="busy-tag">ยังเล่นคอร์ท {b.courtNo}</span> : null;
}

function Team({ label, side, players, slots = 2, onTap, selected, busy }: { label: string; side: "a" | "b"; players: SessionPlayerView[]; slots?: number; onTap?: (p: SessionPlayerView) => void; selected?: string | null; busy?: Busy }) {
  const empty = Math.max(0, slots - players.length);
  return (
    <div className={`team ${side}`}>
      <div className="tl">{label}</div>
      {players.map((p) =>
        onTap ? (
          <button key={p.playerId} className={`pl${selected === p.playerId ? " sel" : ""}`} onClick={() => onTap(p)}>
            <span className="nm">{p.nickname}</span>
            <span className="rt"><BusyTag playerId={p.playerId} busy={busy} /><Lv level={p.level} /><span className="edit">✎</span></span>
          </button>
        ) : (
          <div key={p.playerId} className="pl"><span className="nm">{p.nickname}</span><span className="rt"><BusyTag playerId={p.playerId} busy={busy} /><Lv level={p.level} /></span></div>
        ),
      )}
      {Array.from({ length: empty }, (_, i) => (
        <div key={`e${i}`} className="pl mut">— ว่าง —</div>
      ))}
      <div className="sum">พลัง {teamPoints(players)} แต้ม</div>
    </div>
  );
}

export function Teams({ teamA, teamB, onTap, selected, busy }: { teamA: SessionPlayerView[]; teamB: SessionPlayerView[]; onTap?: (p: SessionPlayerView) => void; selected?: string | null; busy?: Busy }) {
  return (
    <div className="teams">
      <Team label="ทีม A" side="a" players={teamA} onTap={onTap} selected={selected} busy={busy} />
      <div className="vsw"><span className="vs">VS</span></div>
      <Team label="ทีม B" side="b" players={teamB} onTap={onTap} selected={selected} busy={busy} />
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
 * is given (organizer). Buttons come in as children; the waiting-team box as `waitingBox`.
 */
export function CourtCard({ court, onTapPlayer, emptyText, children, waitingBox }: { court: CourtView; onTapPlayer?: (p: SessionPlayerView) => void; emptyText: string; children?: React.ReactNode; waitingBox?: React.ReactNode }) {
  const m = court.match;
  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <b>คอร์ท {court.courtNo}</b>
        <StateBadge court={court} />
      </div>
      {m ? <Teams teamA={m.teamA} teamB={m.teamB} onTap={!m.started ? onTapPlayer : undefined} busy={m.busy} /> : <div className="empty">{emptyText}</div>}
      {children}
      {waitingBox}
    </div>
  );
}

/** "คู่ถัดไปคอร์ท N": the waiting team arranged for this court. Buttons only for the organizer. */
export function WaitingBox({ court, onEdit, onReroll, onClear, busy }: { court: CourtView; onEdit?: () => void; onReroll?: () => void; onClear?: () => void; busy?: boolean }) {
  const w = court.waiting;
  if (!w) {
    if (!onEdit) return null;
    return (
      <button className="btn sm ghost" style={{ marginTop: 12 }} disabled={busy} onClick={onEdit}>
        ＋ วางทีมรอคอร์ท {court.courtNo}
      </button>
    );
  }
  const n = w.teamA.length + w.teamB.length;
  return (
    <div className="wbox">
      <div className="row" style={{ marginBottom: 6 }}>
        <b style={{ fontSize: 13 }}>📌 คู่ถัดไปคอร์ท {court.courtNo}</b>
        {n < 4 ? <span className="pill" style={{ background: "#111", color: "#fff" }}>ไม่ครบ {n}/4</span> : <span className="mut">ลงต่อเมื่อเกมนี้จบ</span>}
      </div>
      <Teams teamA={w.teamA} teamB={w.teamB} busy={w.busy} />
      {n < 4 && <p className="mut" style={{ marginTop: 6 }}>มีคนพัก/ออก · ตอนลงคอร์ท ระบบจะเติมจากคิวให้ หรือแก้ทีมเอง</p>}
      {onEdit && (
        <div className="row" style={{ marginTop: 8, gap: 8 }}>
          <button className="btn sm ghost" style={{ flex: 1 }} disabled={busy} onClick={onEdit}>✎ แก้ไข</button>
          {n === 4 && onReroll && <button className="btn sm ghost" style={{ flex: 1 }} disabled={busy} onClick={onReroll}>🔀 สลับคู่</button>}
          {onClear && <button className="btn sm ghost" style={{ flex: "none", width: 64 }} disabled={busy} onClick={onClear}>ลบ</button>}
        </div>
      )}
    </div>
  );
}

function QueueRow({ p, i, now, onMenu, highlight }: { p: SessionPlayerView; i: number | null; now: number; onMenu?: (p: SessionPlayerView) => void; highlight?: boolean }) {
  const lp = useLongPress(() => onMenu?.(p));
  return (
    <div className={`q${highlight ? " hi" : ""}`} {...(onMenu ? lp : {})} style={onMenu ? { userSelect: "none", WebkitUserSelect: "none" } : undefined}>
      {i !== null ? <i>{i}</i> : <i className="pin">📌</i>}
      <Lv level={p.level} />
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{p.nickname}</span>
      {p.reservedCourt ? <span className="pill">ทีมรอคอร์ท {p.reservedCourt}</span> : <span className="mut">เล่น {p.gamesPlayed} เกม</span>}
      {onMenu && (
        <button className="x" style={{ color: "#111" }} aria-label="เมนู" onClick={() => onMenu(p)}>⋯</button>
      )}
    </div>
  );
}

/** Queue: the next auto pick highlighted on top, then the rest, then people already in a court's waiting team. */
export function QueueCard({ queue, nextAuto, now, onMenu }: { queue: SessionPlayerView[]; nextAuto: string[]; now: number; onMenu?: (p: SessionPlayerView) => void }) {
  const next = new Set(nextAuto);
  const free = queue.filter((p) => !p.reservedCourt);
  const top = free.filter((p) => next.has(p.playerId));
  const rest = free.filter((p) => !next.has(p.playerId));
  const reserved = queue.filter((p) => p.reservedCourt);
  return (
    <div className="card">
      <div className="row"><b>คิวรอ ({queue.length})</b><span className="mut">เกมน้อย/รอนาน ขึ้นก่อน</span></div>
      {queue.length === 0 && <p className="mut" style={{ padding: "8px 0" }}>ไม่มีคนรอคิว</p>}
      {top.length > 0 && (
        <div className="next">
          <b style={{ fontSize: 13 }}>⭐ คู่ถัดไป (เข้าคอร์ทที่ว่างก่อน)</b>
          {top.map((p, i) => <QueueRow key={p.id} p={p} i={i + 1} now={now} onMenu={onMenu} />)}
        </div>
      )}
      {rest.map((p, i) => <QueueRow key={p.id} p={p} i={top.length + i + 1} now={now} onMenu={onMenu} />)}
      {reserved.map((p) => <QueueRow key={p.id} p={p} i={null} now={now} onMenu={onMenu} />)}
      {onMenu && queue.length > 0 && <div className="hint">👆 กดค้างที่ชื่อ (หรือแตะ ⋯) เพื่อ 😴 พัก หรือ ✕ เอาออก</div>}
    </div>
  );
}

/** "จบเกมคอร์ด N?" confirm, naming who comes in next. */
export function ConfirmEnd({ court, nextAuto, players, busy, onCancel, onConfirm }: { court: CourtView; nextAuto: string[]; players: SessionPlayerView[]; busy?: boolean; onCancel: () => void; onConfirm: () => void }) {
  if (!court.match) return null;
  return (
    <div className="dlg-bg" onClick={onCancel}>
      <div className="dlg" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <b style={{ fontSize: 24 }}>จบเกมคอร์ท {court.courtNo}?</b>
        <div style={{ margin: "12px 0" }}>
          <Teams teamA={court.match.teamA} teamB={court.match.teamB} />
        </div>
        <p style={{ marginBottom: 12 }}>4 คนนี้จะกลับไปต่อคิว และคู่ถัดไปจะเข้าคอร์ท</p>
        <p className="mut" style={{ marginBottom: 14 }}>{nextUpText(court, nextAuto, players)}</p>
        <div className="row" style={{ gap: 12 }}>
          <button className="btn ghost" style={{ width: "40%" }} onClick={onCancel}>ยกเลิก</button>
          <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={onConfirm}>ยืนยัน จบเกม</button>
        </div>
      </div>
    </div>
  );
}

export function GamesCard({ players }: { players: SessionPlayerView[] }) {
  return (
    <div className="card">
      <b>จำนวนเกมของแต่ละคน</b>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8, fontSize: 13 }}>
        {[...players].sort((a, b) => b.gamesPlayed - a.gamesPlayed).map((p) => (
          <span className="pill" key={p.id} style={p.status === "left" ? { opacity: 0.5 } : undefined}>{p.nickname} {p.gamesPlayed}</span>
        ))}
      </div>
    </div>
  );
}
