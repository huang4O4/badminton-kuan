import { describe, expect, it } from "vitest";
import { newSessionPlayerRow, registeredLevel } from "../src/lib/join";
import { LEFT_ERROR, NEW_PLAYER_STATUS, ownStatusChange } from "../src/lib/ready";

const LEVELS = ["ลูกเจี๊ยบ", "ไก่โอ๊ค", "ไก่แจ้"];

describe("ลงทะเบียนจากหน้าแชร์: เข้าก๊วนนี้เลยเป็นไม่พร้อม", () => {
  it("register adds the player to this session as resting with the picked level", () => {
    const row = newSessionPlayerRow("s1", { id: "p1", level: "ไก่แจ้", level_session_id: "s1" }, LEVELS, "ไก่แจ้");
    expect(row).toEqual({ session_id: "s1", player_id: "p1", level: "ไก่แจ้", status: "resting" });
    expect(row.status).toBe(NEW_PLAYER_STATUS);
  });

  it("an existing roster player registering here gets the level picked now for this session", () => {
    const row = newSessionPlayerRow("s2", { id: "p1", level: "ไก่แจ้", level_session_id: "s1" }, LEVELS, "ไก่โอ๊ค");
    expect(row).toMatchObject({ session_id: "s2", level: "ไก่โอ๊ค", status: "resting" });
  });

  it("a level not in this ก๊วน's list is never stored", () => {
    expect(newSessionPlayerRow("s1", { id: "p1" }, LEVELS, "ไก่ชน").level).toBeNull();
  });

  it("joining without a pick: the level registered for THIS ก๊วน, else none (stays unpaired until the organizer sets one)", () => {
    expect(newSessionPlayerRow("s1", { id: "p1", level: "ไก่โอ๊ค", level_session_id: "s1" }, LEVELS).level).toBe("ไก่โอ๊ค");
    expect(newSessionPlayerRow("s2", { id: "p1", level: "ไก่โอ๊ค", level_session_id: "s1" }, LEVELS).level).toBeNull();
    expect(registeredLevel({ id: "p1", level: "ไก่โอ๊ค", level_session_id: "s2" }, "s1", LEVELS)).toBeNull();
  });
});

describe("กดพร้อมจากหน้าแชร์ ตอนยังไม่อยู่ในก๊วนนี้", () => {
  it("a roster player not in this session pressing พร้อม joins (then goes waiting)", () => {
    expect(ownStatusChange("me", undefined, true, false)).toEqual({ ok: true, change: true, join: true });
  });

  it("pressing ไม่พร้อม while not in the session does nothing", () => {
    expect(ownStatusChange("me", undefined, false, false)).toEqual({ ok: true, change: false });
  });

  it("removed by the organizer (left): cannot rejoin themselves", () => {
    expect(ownStatusChange("me", { playerId: "me", status: "left" }, true, false)).toEqual({ ok: false, status: 403, error: LEFT_ERROR });
  });

  it("not registered in the roster: must log in and register first", () => {
    expect(ownStatusChange(null, undefined, true, false)).toMatchObject({ ok: false, status: 401 });
  });
});
