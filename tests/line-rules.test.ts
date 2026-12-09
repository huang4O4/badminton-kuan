import { describe, expect, it } from "vitest";
import { addFriendUrlFor, adoptedFloor, bangkokMonth, grantSlots, lineToggleError, needsSync, parseLimit, placementText, sidesFor } from "../src/lib/line-rules";

describe("line rules", () => {
  it("bangkokMonth flips at Bangkok midnight", () => {
    expect(bangkokMonth(new Date("2026-11-30T16:59:59Z"))).toBe("2026-11");
    expect(bangkokMonth(new Date("2026-11-30T17:00:00Z"))).toBe("2026-12");
    expect(bangkokMonth(new Date("2026-12-31T17:00:00Z"))).toBe("2027-01");
  });
  it("parseLimit defaults to 290", () => {
    for (const v of [undefined, null, "", "abc", "0", "-5", "250.7"]) expect(parseLimit(v)).toBe(290);
    expect(parseLimit("250")).toBe(250);
  });
  it("grantSlots mirrors reserve_line_push", () => {
    expect(grantSlots(null, 4, 290)).toBe(4);
    expect(grantSlots({ sent: 288, exhausted: false }, 4, 290)).toBe(2);
    expect(grantSlots({ sent: 290, exhausted: false }, 4, 290)).toBe(0);
    expect(grantSlots({ sent: 300, exhausted: false }, 4, 290)).toBe(0);
    expect(grantSlots({ sent: 0, exhausted: true }, 4, 290)).toBe(0);
    expect(grantSlots({ sent: 0, exhausted: false }, 0, 290)).toBe(0);
  });
  it("adoptedFloor: own count rises to match LINE's remaining", () => {
    expect(adoptedFloor(290, { limit: 300, used: 120 })).toBe(110);
    expect(adoptedFloor(290, { limit: 300, used: 310 })).toBe(290);
    expect(adoptedFloor(290, { limit: null, used: 5 })).toBeNull();
  });
  it("needsSync after 5 minutes or never", () => {
    const now = Date.parse("2026-12-08T12:00:00Z");
    expect(needsSync(null, now)).toBe(true);
    expect(needsSync("2026-12-08T11:56:00Z", now)).toBe(false);
    expect(needsSync("2026-12-08T11:54:00Z", now)).toBe(true);
  });
  it("addFriendUrlFor URL-encodes the @", () => {
    expect(addFriendUrlFor("@603hlyhr")).toBe("https://line.me/R/ti/p/%40603hlyhr");
    expect(addFriendUrlFor("603hlyhr")).toBe("https://line.me/R/ti/p/%40603hlyhr");
  });
  it("sidesFor splits partner / opponents for the recipient", () => {
    const mps = [{ player_id: "a", team: "A" as const }, { player_id: "b", team: "A" as const }, { player_id: "c", team: "B" as const }, { player_id: "d", team: "B" as const }];
    expect(sidesFor("c", mps)).toEqual({ partner: ["d"], opponents: ["a", "b"] });
  });
  it("placementText", () => {
    const base = { court: 5, partner: ["บี"], opponents: ["ต้น", "เอ"], url: "https://kuan.test/s/abcdefghjk" };
    expect(placementText({ ...base, waitFor: [] })).toBe("🏸 ถึงคิวคุณแล้ว! ไปคอร์ท 5\n\n🤝 คู่ของคุณ\n• บี\n\n🆚 ฝั่งตรงข้าม\n• ต้น\n• เอ\n\nดูคิว: https://kuan.test/s/abcdefghjk");
    expect(placementText({ ...base, waitFor: ["ปอ", "มิ้น"] })).toBe("🏸 ถึงคิวคุณแล้ว! ไปคอร์ท 5\n\n🤝 คู่ของคุณ\n• บี\n\n🆚 ฝั่งตรงข้าม\n• ต้น\n• เอ\n\n⏳ รอ ปอ, มิ้น เล่นจบก่อนเริ่ม\n\nดูคิว: https://kuan.test/s/abcdefghjk");
  });
  it("lineToggleError", () => {
    expect(lineToggleError("organizer", true)).toEqual({ status: 403, message: "ไม่มีสิทธิ์" });
    expect(lineToggleError("super_admin", false)).toEqual({ status: 400, message: "ยังไม่ได้ตั้งค่า LINE" });
    expect(lineToggleError("super_admin", true)).toBeNull();
  });
});
