"use client";
import { duplicateIndexes, MAX_COURTS, nextUnused } from "@/lib/courts";

/**
 * จำนวนคอร์ท stepper + one "เลขคอร์ทที่จองได้" input per court. ＋ adds the next unused number, − removes the last
 * (blocked while that court has a game: `lockedFrom` = number of slots that hold a game, counted from slot 1).
 * Values are strings while typing; duplicates get a red border.
 */
export function CourtNumbersEditor({ value, onChange, playing = new Set<number>(), minCount = 1 }: { value: string[]; onChange: (v: string[]) => void; playing?: Set<number>; minCount?: number }) {
  const dup = duplicateIndexes(value);
  const canRemove = value.length > Math.max(1, minCount);
  return (
    <>
      <div className="row">
        <b>จำนวนคอร์ท</b>
        <div className="row" style={{ gap: 14 }}>
          <button type="button" className="step" disabled={!canRemove} onClick={() => onChange(value.slice(0, -1))}>−</button>
          <b style={{ fontSize: 22 }}>{value.length}</b>
          <button type="button" className="step on" disabled={value.length >= MAX_COURTS} onClick={() => onChange([...value, String(nextUnused(value))])}>＋</button>
        </div>
      </div>
      <div className="court-nums">
        <span className="flab">เลขคอร์ทที่จองได้</span>
        <div className="row-nums">
          {value.map((v, i) => (
            <div key={i} className={`num${playing.has(i + 1) ? " locked" : ""}`}>
              <span className="slot">ช่อง {i + 1}</span>
              <input
                className={dup.has(i) ? "err" : ""}
                value={v}
                maxLength={3}
                inputMode="numeric"
                aria-label={`เลขคอร์ทช่อง ${i + 1}`}
                onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value.replace(/[^0-9]/g, "").slice(0, 3) : x)))}
              />
              {playing.has(i + 1) && <span className="badge-play">มีเกม</span>}
            </div>
          ))}
        </div>
        {dup.size > 0 ? (
          <div className="hint-err">⚠ เลขคอร์ทซ้ำกัน</div>
        ) : playing.size > 0 ? (
          <div className="hint-live">คอร์ทที่มีเกม <b>เปลี่ยนเลขได้</b> แต่ <b>ลบไม่ได้</b> (กด − ลบได้เฉพาะคอร์ทว่างท้ายสุด)</div>
        ) : (
          <div className="hint-ok">ใส่เลขจริงที่จองได้ · กด ＋ เพิ่มช่อง / − ลบช่องท้าย</div>
        )}
      </div>
    </>
  );
}

/** Inputs are complete and unique. */
export const courtNumbersValid = (v: string[]) => v.length > 0 && v.every((x) => /^[0-9]{1,3}$/.test(x) && Number(x) >= 1) && duplicateIndexes(v).size === 0;
