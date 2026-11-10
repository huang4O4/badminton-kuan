import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addLevelError, DEFAULT_LEVELS, levelPoints, levelTone, parseLevels, sessionLevels } from "../src/lib/levels";
import { buildHistory, pickFromEveryone, sortQueue, type QueuePlayer } from "../src/lib/pairing";
import { onCourtLabel } from "../src/lib/ready";

const FIVE = [...DEFAULT_LEVELS, "พญาไก่"];

describe("ระดับมือ list (สร้างก๊วนใหม่)", () => {
  it("defaults to the 4 levels weakest → strongest", () => {
    expect(DEFAULT_LEVELS).toEqual(["ลูกเจี๊ยบ", "ไก่โอ๊ค", "ไก่แจ้", "ไก่ชน"]);
    expect(parseLevels(undefined)).toEqual({ ok: true, levels: DEFAULT_LEVELS });
    expect(sessionLevels(null)).toEqual(DEFAULT_LEVELS); // existing ก๊วน
  });

  it("accepts a custom list, trimmed, 1..6 unique names of at most 12 characters", () => {
    expect(parseLevels([" มือใหม่ ", "เก่ง"])).toEqual({ ok: true, levels: ["มือใหม่", "เก่ง"] });
    expect(parseLevels(FIVE)).toEqual({ ok: true, levels: FIVE });
    expect(parseLevels(["1"])).toEqual({ ok: true, levels: ["1"] }); // a single level is fine
    expect(parseLevels([]).ok).toBe(false); // emptying the list is only for starting over
    expect(parseLevels(["a", "b", "c", "d", "e", "f", "g"]).ok).toBe(false);
    expect(parseLevels(["a", " a"]).ok).toBe(false);
    expect(parseLevels(["a", "1234567890123"]).ok).toBe(false);
    expect(parseLevels(["a", ""]).ok).toBe(false);
    expect(parseLevels("ลูกเจี๊ยบ").ok).toBe(false);
  });

  it("add: trimmed name, no duplicates, max 6", () => {
    expect(addLevelError(DEFAULT_LEVELS, "  ")).not.toBeNull();
    expect(addLevelError(DEFAULT_LEVELS, " ไก่ชน ")).toBe("มีระดับนี้แล้ว");
    expect(addLevelError(DEFAULT_LEVELS, "พญาไก่")).toBeNull();
    expect(addLevelError([...FIVE, "เทพ"], "x")).not.toBeNull();
  });

  it("points follow the order; removing a level renumbers the rest", () => {
    expect(FIVE.map((l) => levelPoints(FIVE, l))).toEqual([1, 2, 3, 4, 5]);
    const noChick = DEFAULT_LEVELS.slice(1);
    expect(levelPoints(noChick, "ไก่โอ๊ค")).toBe(1);
    expect(levelPoints(noChick, "ลูกเจี๊ยบ")).toBeNull(); // not in this ก๊วน's list
    expect(levelPoints(FIVE, null)).toBeNull();
  });

  it("colours follow the place in the list: yellow, green, sky, navy, orange, red", () => {
    expect(DEFAULT_LEVELS.map((l) => levelTone(DEFAULT_LEVELS, l))).toEqual(["L1", "L2", "L3", "L4"]);
    const six = ["1", "2", "3", "4", "5", "6"];
    expect(six.map((l) => levelTone(six, l))).toEqual(["L1", "L2", "L3", "L4", "L5", "L6"]);
    expect(levelTone(DEFAULT_LEVELS.slice(1), "ไก่ชน")).toBe("L3"); // removing one recolours by the new order
    expect(levelTone(FIVE, null)).toBe("none");
    expect(levelTone(FIVE, "ไม่มีในก๊วนนี้")).toBe("none");
  });

  it("the migration wipes every saved level and gives old ก๊วน the defaults", () => {
    const sql = readFileSync(new URL("../supabase/migrations/20261110000012_session_levels.sql", import.meta.url), "utf8");
    expect(sql).toMatch(/update public\.players set level = null/);
    expect(sql).toMatch(/update public\.session_players set level = null/);
    expect(sql).toMatch(/update public\.sessions set levels = array\['ลูกเจี๊ยบ','ไก่โอ๊ค','ไก่แจ้','ไก่ชน'\] where levels is null/);
  });
});

const q = (id: string, points: number | null, gamesPlayed = 0, queuedAt = 0): QueuePlayer => ({ playerId: id, points, status: "waiting", gamesPlayed, queuedAt });

describe("ยังไม่มีระดับ", () => {
  it("players with no level are never auto-picked", () => {
    const players = [q("x", null, 0, 0), q("a", 1, 0, 1), q("b", 2, 0, 2), q("c", 3, 0, 3), q("d", 4, 0, 4)];
    expect(sortQueue(players).map((p) => p.playerId)).not.toContain("x");
    const s = pickFromEveryone(players, new Set(), buildHistory([]))!;
    expect([...s.teamA, ...s.teamB].sort()).toEqual(["a", "b", "c", "d"]);
    expect(pickFromEveryone(players.slice(0, 4), new Set(), buildHistory([]))).toBeNull();
  });
});

describe("roster: รอเริ่ม vs กำลังเล่น", () => {
  const court = (started: boolean, ids: string[]) => ({ match: { started, teamA: ids.slice(0, 2).map((playerId) => ({ playerId })), teamB: ids.slice(2).map((playerId) => ({ playerId })) } });
  it("only on a court not started yet = รอเริ่ม", () => {
    expect(onCourtLabel([court(false, ["a", "b", "c", "d"])], "a")).toBe("รอเริ่ม");
  });
  it("in a started game = กำลังเล่น", () => {
    expect(onCourtLabel([court(true, ["a", "b", "c", "d"])], "a")).toBe("กำลังเล่น");
  });
  it("on a รอเริ่ม court and still playing on another court = กำลังเล่น", () => {
    expect(onCourtLabel([court(true, ["a", "b", "c", "d"]), { match: null }, court(false, ["a", "e", "f", "g"])], "a")).toBe("กำลังเล่น");
    expect(onCourtLabel([court(true, ["a", "b", "c", "d"]), court(false, ["a", "e", "f", "g"])], "e")).toBe("รอเริ่ม");
  });
});
