"use client";
import { Fragment, useState } from "react";
import { MIN_GAMES, pct } from "@/lib/ranking";
import type { FinishedGame, RankEntry, SessionState } from "@/lib/types";
import { PickTeam } from "./court";
import { Av, Lv } from "./ui";

export type Tab = "queue" | "rank";

/** คิว | แรงค์ */
export function Tabs({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <div className="tabs" role="tablist">
      <button role="tab" aria-selected={tab === "queue"} className={tab === "queue" ? "on" : ""} onClick={() => onTab("queue")}>คิว</button>
      <button role="tab" aria-selected={tab === "rank"} className={tab === "rank" ? "on" : ""} onClick={() => onTab("rank")}>แรงค์</button>
    </div>
  );
}

const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" }) : "");
const resetWhen = (iso: string) => {
  const d = new Date(iso);
  const day = d.toLocaleDateString("th-TH", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Bangkok" });
  return `${day} ${hhmm(iso)}`;
};
const names = (ps: { nickname: string }[]) => ps.map((p) => p.nickname).join(" · ");

function RankItem({ r, onTap }: { r: RankEntry; onTap: () => void }) {
  const top = r.rank && r.rank <= 3 ? ` top${r.rank}` : "";
  return (
    <button type="button" className={`ritem${top}${r.rank ? "" : " nr"}`} onClick={onTap}>
      <span className="rno">{r.rank ?? "—"}</span>
      <span className="rinfo">
        <span className="rname"><Av name={r.nickname} src={r.pictureUrl} />{r.nickname} <Lv level={r.level} /></span>
        {r.rank ? (
          <span className="rstats"><span>ชนะ <b>{r.wins}</b></span><span>แพ้ <b>{r.losses}</b></span><span>แมท <b>{r.matches}</b></span></span>
        ) : (
          <span className="nr-note">ยังไม่ติดอันดับ (เล่น {r.matches}/{MIN_GAMES} เกม)</span>
        )}
      </span>
      {r.rank !== null && <span className="rrate"><span className="pct">{pct(r)}</span><span className="lbl">อัตราชนะ</span></span>}
    </button>
  );
}

/** Player info: rank, wins, losses, total matches, win rate (this ก๊วน only). `total` = number of ranked players. */
export function InfoSheet({ r, total, close }: { r: RankEntry; total: number; close: () => void }) {
  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="grab" />
        <div className="info-head">
          <Av name={r.nickname} src={r.pictureUrl} size="lg" style={{ borderRadius: 12 }} />
          <div className="who">
            <div className="nm">{r.nickname}</div>
            <div className="mut"><Lv level={r.level} /> · {r.rank ? `อันดับ ${r.rank} จาก ${total} คน` : `ยังไม่ติดอันดับ (เล่น ${r.matches}/${MIN_GAMES} เกม)`}</div>
            {r.pictureUrl && <div className="mut" style={{ marginTop: 2 }}>ลงทะเบียนจาก LINE</div>}
          </div>
        </div>
        <div className="info-grid">
          <div className="info-cell hi"><div className="k">อันดับ</div><div className="v">{r.rank ? `#${r.rank}` : "—"}</div></div>
          <div className="info-cell hi"><div className="k">อัตราชนะ</div><div className="v">{pct(r)}</div></div>
          <div className="info-cell"><div className="k">ชนะ</div><div className="v">{r.wins}</div></div>
          <div className="info-cell"><div className="k">แพ้</div><div className="v">{r.losses}</div></div>
          <div className="info-cell" style={{ gridColumn: "1 / -1" }}><div className="k">แมททั้งหมด</div><div className="v">{r.matches}</div></div>
        </div>
        <p className="hint">สถิติของก๊วนนี้เท่านั้น · เริ่มนับเมื่อบันทึกผลแพ้ชนะ</p>
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={close}>ปิด</button>
      </div>
    </div>
  );
}

/** แก้ผู้ชนะ (organizer). */
function FixSheet({ g, busy, onSave, close }: { g: FinishedGame; busy?: boolean; onSave: (w: "A" | "B") => void; close: () => void }) {
  const [w, setW] = useState<"A" | "B" | null>(g.winner === "A" ? "B" : g.winner === "B" ? "A" : null);
  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="grab" />
        <h2 className="sheet-h">แก้ผู้ชนะ</h2>
        <p className="sheet-sub">คอร์ท {g.courtNo} · {hhmm(g.endedAt)}{g.winner ? ` · ผลเดิม: ทีม ${g.winner} ชนะ` : " · ยังไม่มีผล"}</p>
        <div className="wpick">
          <PickTeam label="ทีม A" players={g.teamA} selected={w === "A"} onPick={() => setW("A")} />
          <div className="pick-vs">VS</div>
          <PickTeam label="ทีม B" players={g.teamB} selected={w === "B"} onPick={() => setW("B")} />
        </div>
        <button className="btn" disabled={busy || !w || w === g.winner} onClick={() => w && onSave(w)}>✓ บันทึก{w ? ` · ทีม ${w} ชนะ` : ""}</button>
        <button className="btn ghost" style={{ marginTop: 10 }} onClick={close}>ยกเลิก</button>
      </div>
    </div>
  );
}

/** รีเซ็ตแรงค์ก๊วนนี้ confirm (organizer, destructive). */
function ResetSheet({ name, busy, onConfirm, close }: { name: string; busy?: boolean; onConfirm: () => void; close: () => void }) {
  return (
    <div className="sheet-bg" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="grab" />
        <h2 className="sheet-h">รีเซ็ตแรงค์ก๊วนนี้?</h2>
        <p className="sheet-sub">{name} · สถิติแพ้ชนะจะเริ่มนับใหม่จาก 0</p>
        <div className="warn-box">
          <b>จะเกิดอะไรขึ้น</b><br />
          · อันดับ / ชนะ / แพ้ ของทุกคนในก๊วนนี้ → <b>0</b><br />
          · เกมที่เล่นไปแล้ว <b>ยังอยู่ในประวัติ</b> แต่ไม่นับแรงค์<br />
          · เกมใหม่หลังจากนี้ จะนับแรงค์ตามปกติ<br />
          · ก๊วนอื่นไม่กระทบ
        </div>
        <button className="btn red" style={{ marginBottom: 8 }} disabled={busy} onClick={onConfirm}>↺ ยืนยันรีเซ็ตแรงค์</button>
        <button className="btn ghost" onClick={close}>ยกเลิก</button>
      </div>
    </div>
  );
}

/** แรงค์ tab: search, ranked list, ยังไม่ติดอันดับ; organizer also gets the game history with แก้ผู้ชนะ. */
export function RankTab({ st, busy, onFixWinner, onResetRank }: { st: Pick<SessionState, "rank" | "history"> & { session: Pick<SessionState["session"], "name" | "rank_reset_at"> }; busy?: boolean; onFixWinner?: (matchId: string, winner: "A" | "B") => Promise<boolean>; onResetRank?: () => Promise<boolean> }) {
  const [q, setQ] = useState("");
  const [info, setInfo] = useState<RankEntry | null>(null);
  const [fix, setFix] = useState<FinishedGame | null>(null);
  const [resetting, setResetting] = useState(false);
  const resetAt = st.session.rank_reset_at;
  const firstOld = st.history.findIndex((g) => g.beforeReset);
  const term = q.trim().toLowerCase();
  const hit = (r: RankEntry) => !term || r.nickname.toLowerCase().includes(term);
  const ranked = st.rank.ranked.filter(hit);
  const unranked = st.rank.unranked.filter(hit);
  return (
    <>
      <div className="search">
        <span className="ico">🔍</span>
        <input type="search" placeholder="ค้นหาชื่อ" value={q} onChange={(e) => setQ(e.target.value)} aria-label="ค้นหาชื่อ" />
      </div>
      <div className="rank-meta"><span>เรียงตาม ชนะ → อัตราชนะ · ขั้นต่ำ {MIN_GAMES} เกม</span><b>{st.rank.ranked.length} คนติดอันดับ</b></div>
      {ranked.length === 0 && unranked.length === 0 && (
        <div className="empty">{term ? "ไม่พบชื่อนี้" : "ยังไม่มีผลแพ้ชนะ"}{!term && resetAt && <><br />รีเซ็ตแล้ว · เกมใหม่จะเริ่มนับแรงค์</>}</div>
      )}
      <div className="rlist">{ranked.map((r) => <RankItem key={r.playerId} r={r} onTap={() => setInfo(r)} />)}</div>
      {unranked.length > 0 && (
        <div className="unranked">
          <div className="uh">ยังไม่ติดอันดับ</div>
          <div className="rlist">{unranked.map((r) => <RankItem key={r.playerId} r={r} onTap={() => setInfo(r)} />)}</div>
        </div>
      )}
      {onResetRank && (
        <>
          {resetAt && <p className="reset-note">↺ รีเซ็ตแรงค์เมื่อ <b>{resetWhen(resetAt)}</b> · เกมก่อนหน้าไม่นับอันดับ</p>}
          <button className="btn warn" style={{ marginTop: 12 }} disabled={busy} onClick={() => setResetting(true)}>↺ รีเซ็ตแรงค์ก๊วนนี้</button>
          {!resetAt && <p className="mut" style={{ textAlign: "center", marginTop: 6 }}>ล้างสถิติแพ้ชนะของก๊วนนี้ แล้วเริ่มนับใหม่ · ประวัติเกมยังอยู่</p>}
        </>
      )}
      {onFixWinner && (
        <div className="card" style={{ marginTop: 16 }}>
          <b>ประวัติเกม</b>
          <p className="mut" style={{ marginBottom: 8 }}>{firstOld >= 0 ? "ประวัติยังอยู่ · แก้ผู้ชนะได้ แต่ไม่นับแรงค์จนกว่าจะมีเกมใหม่หลังรีเซ็ต" : "ถ้าบันทึกผิด ผู้จัดกดแก้ผลได้"}</p>
          {st.history.length === 0 && <p className="mut">ยังไม่มีเกมที่จบ</p>}
          <div className="hist">
            {st.history.map((g, i) => {
              const [win, lose] = g.winner === "B" ? [g.teamB, g.teamA] : [g.teamA, g.teamB];
              return (
                <Fragment key={g.id}>
                {i === firstOld && <div className="divider-reset">ก่อนรีเซ็ต · ไม่นับแรงค์</div>}
                <div className={`hitem${g.beforeReset ? " dimmed" : ""}`}>
                  <div className="htop"><b style={{ fontSize: 13 }}>คอร์ท {g.courtNo}</b><span className="when">{hhmm(g.endedAt)}</span></div>
                  {g.winner ? (
                    <div className="match"><span className="win">ชนะ {names(win)}</span> <span className="lose">แพ้ {names(lose)}</span></div>
                  ) : (
                    <div className="match"><span className="lose">{g.autoClosed ? "ปิดอัตโนมัติ · ไม่นับแรงค์" : "ไม่มีผล"} · {names(g.teamA)} VS {names(g.teamB)}</span></div>
                  )}
                  <div className="fix"><button className="btn sm ghost" disabled={busy} onClick={() => setFix(g)}>✎ แก้ผู้ชนะ</button></div>
                </div>
                </Fragment>
              );
            })}
          </div>
        </div>
      )}
      {resetting && onResetRank && <ResetSheet name={st.session.name} busy={busy} close={() => setResetting(false)} onConfirm={async () => (await onResetRank()) && setResetting(false)} />}
      {info && <InfoSheet r={info} total={st.rank.ranked.length} close={() => setInfo(null)} />}
      {fix && onFixWinner && <FixSheet g={fix} busy={busy} close={() => setFix(null)} onSave={async (w) => (await onFixWinner(fix.id, w)) && setFix(null)} />}
    </>
  );
}
