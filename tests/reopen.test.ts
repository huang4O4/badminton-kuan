import { describe, expect, it } from "vitest";
import { bangkokEndMs, reopenError } from "../src/lib/reopen";

describe("เปิดก๊วนอีกครั้ง", () => {
  const now = new Date("2026-11-06T09:00:00Z").getTime(); // 16:00 Bangkok
  it("reads date + เลิก in Bangkok time", () => {
    expect(bangkokEndMs("2026-11-06", "21:00")).toBe(new Date("2026-11-06T14:00:00Z").getTime());
    expect(bangkokEndMs("2026-11-06", "21:00:00")).toBe(new Date("2026-11-06T14:00:00Z").getTime());
    expect(bangkokEndMs("06/11/2026", "21:00")).toBeNull();
  });
  it("rejects an end time that has passed or is missing", () => {
    expect(reopenError("2026-11-06", "21:00", now)).toBeNull();
    expect(reopenError("2026-11-06", "15:59", now)).toBe("เวลาเลิกผ่านไปแล้ว");
    expect(reopenError("2026-11-05", "23:00", now)).toBe("เวลาเลิกผ่านไปแล้ว");
    expect(reopenError("2026-11-06", "", now)).toBe("กรุณาใส่วันที่และเวลาเลิก");
  });
});
