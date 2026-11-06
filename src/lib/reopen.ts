/** เปิดก๊วนอีกครั้ง: the new date/time must end in the future (Asia/Bangkok, UTC+7, no DST). Pure. */
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Epoch ms of play date + เลิก time in Bangkok, or null when the input is not a valid date/time. */
export function bangkokEndMs(playDate: string, endTime: string): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(playDate);
  const t = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(endTime);
  if (!d || !t) return null;
  return Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]) - BANGKOK_OFFSET_MS;
}

/** Error text for the reopen form, or null when it is fine. */
export function reopenError(playDate: string, endTime: string, now: number): string | null {
  const end = bangkokEndMs(playDate, endTime);
  if (end === null) return "กรุณาใส่วันที่และเวลาเลิก";
  return end <= now ? "เวลาเลิกผ่านไปแล้ว" : null;
}
