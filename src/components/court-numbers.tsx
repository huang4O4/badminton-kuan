"use client";
import { duplicateIndexes, MAX_COURTS, nextCourtNumber } from "@/lib/courts";

/**
 * จำนวนคอร์ท stepper + one "เลขคอร์ทที่จองได้" input per court. Games are stored by the real court number, so any court
 * may be added, closed (✕ ปิด on its row, or − for the last open one) or renumbered, except a court that has a game
 * (`playing` = real numbers with a game): its row is locked. ＋ suggests the highest number + 1 and appends a row.
 * Rows are not reordered while typing (inputs would jump); the server saves the numbers ascending, so the list comes
 * back sorted after save. Values are strings while typing; duplicates get a red border.
 */
export function CourtNumbersEditor({ value, onChange, playing = new Set<number>() }: { value: string[]; onChange: (v: string[]) => void; playing?: Set<number> }) {
  const dup = duplicateIndexes(value);
  // the row holding each court with a game (first match), so that number always stays in the list
  const locked = new Set<number>();
  for (const n of playing) {
    const i = value.findIndex((v) => v !== "" && Number(v) === n);
    if (i >= 0) locked.add(i);
  }
  const removable = value.length > 1;
  const lastOpen = value.findLastIndex((_, i) => !locked.has(i));
  const remove = (i: number) => onChange(value.filter((_, j) => j !== i));
  return (
    <>
      <div className="row">
        <b>จำนวนคอร์ท</b>
        <div className="row" style={{ gap: 14 }}>
          <button type="button" className="step" disabled={!removable || lastOpen < 0} onClick={() => remove(lastOpen)} aria-label="ปิดคอร์ทว่างตัวท้าย">−</button>
          <b style={{ fontSize: 22 }}>{value.length}</b>
          <button type="button" className="step on" disabled={value.length >= MAX_COURTS} onClick={() => onChange([...value, String(nextCourtNumber(value))])} aria-label="เพิ่มคอร์ท">＋</button>
        </div>
      </div>
      <div className="court-nums">
        <span className="flab">เลขคอร์ทที่จองได้</span>
        <div className="row-nums">
          {value.map((v, i) => (
            <div key={i} className={`num${locked.has(i) ? " locked" : ""}`}>
              <input
                className={dup.has(i) ? "err" : ""}
                value={v}
                maxLength={3}
                inputMode="numeric"
                readOnly={locked.has(i)}
                aria-label={`เลขคอร์ทตัวที่ ${i + 1}`}
                onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value.replace(/[^0-9]/g, "").slice(0, 3) : x)))}
              />
              {locked.has(i) ? (
                <span className="badge-play">มีเกม</span>
              ) : (
                removable && (
                  <button type="button" className="slot" style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={() => remove(i)} aria-label={`ปิดคอร์ท ${v || "นี้"}`}>
                    ✕ ปิด
                  </button>
                )
              )}
            </div>
          ))}
        </div>
        {dup.size > 0 ? (
          <div className="hint-err">⚠ เลขคอร์ทซ้ำกัน</div>
        ) : locked.size > 0 ? (
          <div className="hint-live">คอร์ทที่มีเกม <b>เปลี่ยนเลขหรือปิดไม่ได้</b> จนกว่าจะจบเกม · คอร์ทอื่นเพิ่ม ปิด หรือแก้เลขได้ เกมไม่ย้ายคอร์ท</div>
        ) : (
          <div className="hint-ok">ใส่เลขจริงที่จองได้ · กด ＋ เพิ่มคอร์ท / ✕ ปิด เพื่อเอาคอร์ทออก</div>
        )}
      </div>
    </>
  );
}

/** Inputs are complete and unique. */
export const courtNumbersValid = (v: string[]) => v.length > 0 && v.every((x) => /^[0-9]{1,3}$/.test(x) && Number(x) >= 1) && duplicateIndexes(v).size === 0;
