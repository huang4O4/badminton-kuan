"use client";
import { createContext, useContext } from "react";
import { DEFAULT_LEVELS, levelTone } from "@/lib/levels";

/** The ก๊วน's level list, for chip colours (each ก๊วน sets its own ระดับมือ). */
const LevelsContext = createContext<string[]>(DEFAULT_LEVELS);

export function LevelsProvider({ levels, children }: { levels: string[]; children: React.ReactNode }) {
  return <LevelsContext.Provider value={levels}>{children}</LevelsContext.Provider>;
}

export const useLevels = () => useContext(LevelsContext);

/** Level badge; null = ยังไม่มีระดับ. */
export function Lv({ level }: { level: string | null }) {
  const levels = useLevels();
  return <span className={`lv ${levelTone(levels, level)}`}>{level ?? "ยังไม่มีระดับ"}</span>;
}
