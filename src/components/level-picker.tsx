"use client";
import { levelTone } from "@/lib/levels";

/** Pick one level from the ก๊วน's list (weakest → strongest); shows "ระดับ n" under each name. */
export function LevelPicker({ levels, value, onChange, legend = true }: { levels: string[]; value: string | null; onChange: (l: string) => void; legend?: boolean }) {
  return (
    <>
      <div className="lv-chips" style={{ gridTemplateColumns: `repeat(${levels.length <= 5 ? levels.length : 3}, 1fr)` }}>
        {levels.map((l, i) => {
          const t = levelTone(levels, l);
          return (
            <button type="button" key={l} className={`chip ${value === l ? `on-${t}` : `c-${t}`}`} onClick={() => onChange(l)}>
              <span>{l}<br /><small>ระดับ {i + 1}</small></span>
            </button>
          );
        })}
      </div>
      {legend && (
        <div className="lv-legend mut">
          {levels.map((l, i) => <span key={l} className={`lv ${levelTone(levels, l)}`}>{l} {i + 1}</span>)}
          <span>(มือใหม่ → เก่งสุด)</span>
        </div>
      )}
    </>
  );
}
