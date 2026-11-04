"use client";
import { LEVEL_LABEL, LEVELS, type Level } from "@/lib/levels";

export function LevelPicker({ value, onChange }: { value: Level | null; onChange: (l: Level) => void }) {
  return (
    <>
      <div className="row">
        {LEVELS.map((l) => (
          <button type="button" key={l} className={`chip ${value === l ? `on-${l}` : `c-${l}`}`} onClick={() => onChange(l)}>
            <span>{l}<br /><small>{LEVEL_LABEL[l]}</small></span>
          </button>
        ))}
      </div>
      <p className="mut" style={{ marginTop: 8 }}>BG=1 มือใหม่ · N=2 ตีเป็นเกม · S=3 ลูกครบ · P=4 จริงจัง</p>
    </>
  );
}
