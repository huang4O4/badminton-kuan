export const LEVELS = ["BG", "N", "S", "P"] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_POINTS: Record<Level, number> = { BG: 1, N: 2, S: 3, P: 4 };

export const LEVEL_LABEL: Record<Level, string> = {
  BG: "มือใหม่",
  N: "ตีเป็นเกม",
  S: "ลูกครบ",
  P: "จริงจัง",
};

export const LEVEL_DESC: Record<Level, string> = {
  BG: "เพิ่งเริ่ม ตีโต้ได้ไม่กี่ลูก ยังจับไม้/ฟุตเวิร์คไม่คล่อง",
  N: "ตีเป็นเกมได้ รู้กติกา เคลียร์/หยอดได้บ้าง",
  S: "ลูกครบ เคลียร์ถึงท้ายคอร์ท ตบ หยอด ดาดได้ เล่นเป็นระบบ",
  P: "เล่นจริงจัง ฟุตเวิร์คดี วางแผนเกมได้ ระดับแข่งขัน",
};

export function isLevel(v: unknown): v is Level {
  return typeof v === "string" && (LEVELS as readonly string[]).includes(v);
}
