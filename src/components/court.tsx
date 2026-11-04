"use client";
import { useEffect, useState } from "react";
import { LEVEL_POINTS } from "@/lib/levels";
import type { CourtView, SessionPlayerView } from "@/lib/types";
import { Lv } from "./ui";

/** Ticking clock corrected for server/client skew. */
export function useNow(serverTime: string) {
  const [skew] = useState(() => new Date(serverTime).getTime() - Date.now());
  const [now, setNow] = useState(() => Date.now() + skew);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + skew), 1000);
    return () => clearInterval(t);
  }, [skew]);
  return now;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
export const waitMin = (iso: string, now: number) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));

function Team({ players, onTap, selected }: { players: SessionPlayerView[]; onTap?: (p: SessionPlayerView) => void; selected?: string | null }) {
  const sum = players.reduce((a, p) => a + LEVEL_POINTS[p.level], 0);
  return (
    <div className="team">
      {players.map((p) =>
        onTap ? (
          <div key={p.playerId}>
            <button className={selected === p.playerId ? "sel" : ""} onClick={() => onTap(p)}><Lv level={p.level} /> <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{p.nickname}</span></button>
          </div>
        ) : (
          <div key={p.playerId}><Lv level={p.level} /> {p.nickname}</div>
        ),
      )}
      <div className="sum">รวม {sum} แต้ม</div>
    </div>
  );
}

export function CourtCard({ court, now, onTap, selected, children }: { court: CourtView; now: number; onTap?: (p: SessionPlayerView) => void; selected?: string | null; children?: React.ReactNode }) {
  const m = court.match;
  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 8 }}>
        <b>คอร์ท {court.courtNo}</b>
        {m ? <span className="pill">⏱ {mmss(now - new Date(m.startedAt).getTime())}</span> : <span className="pill" style={{ background: "#eee", color: "#888" }}>ว่าง</span>}
      </div>
      {m ? (
        <div className="row">
          <Team players={m.teamA} onTap={onTap} selected={selected} />
          <span className="vs">VS</span>
          <Team players={m.teamB} onTap={onTap} selected={selected} />
        </div>
      ) : (
        <p className="mut">รอผู้เล่นในคิวครบ 4 คน</p>
      )}
      {children}
    </div>
  );
}

export function QueueCard({ queue, now, action }: { queue: SessionPlayerView[]; now: number; action?: (p: SessionPlayerView) => React.ReactNode }) {
  return (
    <div className="card">
      <div className="row"><b>คิวรอ ({queue.length})</b><span className="mut">เรียงตามเกมน้อย/รอนาน</span></div>
      {queue.length === 0 && <p className="mut" style={{ padding: "8px 0" }}>ไม่มีคนรอคิว</p>}
      {queue.map((p, i) => (
        <div className="q" key={p.id}>
          <i>{i + 1}</i>
          <Lv level={p.level} />
          <span style={{ flex: 1 }}>{p.nickname}</span>
          <span className="mut">เล่น {p.gamesPlayed} เกม · รอ {waitMin(p.queuedAt, now)} น.</span>
          {action?.(p)}
        </div>
      ))}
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
