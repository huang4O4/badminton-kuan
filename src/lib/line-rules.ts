// Pure rules for the LINE turn-notification feature (no I/O, no server-only).

export const LINE_DEFAULT_LIMIT = 290;
export const LINE_SYNC_MS = 5 * 60_000;

/** "YYYY-MM" of `now` in Bangkok time (UTC+7, no DST). */
export function bangkokMonth(now: Date): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 7);
}

export function parseLimit(raw: string | undefined | null): number {
  if (raw && /^\d+$/.test(raw)) {
    const n = Number(raw);
    if (n > 0) return n;
  }
  return LINE_DEFAULT_LIMIT;
}

/** Mirrors the SQL function reserve_line_push. */
export function grantSlots(row: { sent: number; exhausted: boolean } | null, n: number, limit: number): number {
  return row?.exhausted || n <= 0 ? 0 : Math.min(n, Math.max(limit - (row?.sent ?? 0), 0));
}

/** Own `sent` count only ever rises to LINE's remaining quota; null = unlimited plan / unknown. */
export function adoptedFloor(limit: number, line: { limit: number | null; used: number }): number | null {
  if (line.limit === null) return null;
  return Math.min(limit - Math.max(line.limit - line.used, 0), limit);
}

export function needsSync(checkedAt: string | null, now: number): boolean {
  return !checkedAt || now - Date.parse(checkedAt) >= LINE_SYNC_MS;
}

export function addFriendUrlFor(oaId: string): string {
  return `https://line.me/R/ti/p/${encodeURIComponent(oaId.startsWith("@") ? oaId : "@" + oaId)}`;
}

export function sidesFor(
  recipientId: string,
  mps: { player_id: string; team: "A" | "B" }[],
): { partner: string[]; opponents: string[] } {
  const me = mps.find((m) => m.player_id === recipientId);
  if (!me) return { partner: [], opponents: [] };
  return {
    partner: mps.filter((m) => m.team === me.team && m.player_id !== recipientId).map((m) => m.player_id),
    opponents: mps.filter((m) => m.team !== me.team).map((m) => m.player_id),
  };
}

export function placementText(m: {
  court: number;
  partner: string[];
  opponents: string[];
  waitFor: string[];
  url: string;
}): string {
  // LINE text has no bold, so each name gets its own line to stand out.
  const names = (list: string[]) => list.map((n) => `• ${n}`);
  const lines = [
    `🏸 ถึงคิวคุณแล้ว! ไปคอร์ท ${m.court}`,
    "",
    "🤝 คู่ของคุณ",
    ...names(m.partner),
    "",
    "🆚 ฝั่งตรงข้าม",
    ...names(m.opponents),
    "",
  ];
  if (m.waitFor.length > 0) lines.push(`⏳ รอ ${m.waitFor.join(", ")} เล่นจบก่อนเริ่ม`, "");
  lines.push(`ดูคิว: ${m.url}`);
  return lines.join("\n");
}

export function lineToggleError(role: string, configured: boolean): { status: 403 | 400; message: string } | null {
  if (role !== "super_admin") return { status: 403, message: "ไม่มีสิทธิ์" };
  if (!configured) return { status: 400, message: "ยังไม่ได้ตั้งค่า LINE" };
  return null;
}
