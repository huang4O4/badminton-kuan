"use client";
import { LEVEL_LABEL, LEVEL_POINTS, LEVELS, type Level } from "@/lib/levels";

export function LevelPicker({ value, onChange }: { value: Level | null; onChange: (l: Level) => void }) {
  return (
    <>
      <div className="row">
        {LEVELS.map((l) => (
          <button type="button" key={l} className={`chip ${value === l ? `on-${l}` : `c-${l}`}`} onClick={() => onChange(l)}>
            <span>{LEVEL_LABEL[l]}<br /><small>ระดับ {LEVEL_POINTS[l]}</small></span>
          </button>
        ))}
      </div>
      <div className="lv-legend mut">
        {LEVELS.map((l) => <span key={l} className={`lv ${l}`}>{LEVEL_LABEL[l]} {LEVEL_POINTS[l]}</span>)}
        <span>(มือใหม่ → เก่งสุด)</span>
      </div>
    </>
  );
}
