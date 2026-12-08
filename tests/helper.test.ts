import { describe, expect, it } from "vitest";
import { grantError, HELPER_ACTIONS, isActiveHelper, isHelperAction } from "../src/lib/helper";

describe("🛠 ผู้ช่วย: allowed actions", () => {
  it("court actions only", () => {
    expect([...HELPER_ACTIONS].sort()).toEqual(["cancel_game", "deal", "end_match", "fill", "set_winner", "start_game", "swap", "team_delete", "team_move", "team_save"]);
  });

  it("everything else stays organizer-only", () => {
    for (const t of ["start", "end_session", "reopen", "settings", "rank_reset", "auto_start", "rest", "level", "remove", "rejoin", "add", "add_self", "helper", "line_notify", "delete", undefined, 1])
      expect(isHelperAction(t)).toBe(false);
  });
});

describe("🛠 ผู้ช่วย: who", () => {
  it("in the ก๊วน, not left, flag on", () => {
    expect(isActiveHelper({ status: "waiting", helper: true })).toBe(true);
    expect(isActiveHelper({ status: "resting", helper: true })).toBe(true);
    expect(isActiveHelper({ status: "left", helper: true })).toBe(false);
    expect(isActiveHelper({ status: "waiting", helper: false })).toBe(false);
    expect(isActiveHelper(null)).toBe(false);
  });

  it("granting: LINE-linked members still in the ก๊วน only; revoking always works", () => {
    expect(grantError({ status: "resting", lineLinked: true }, true)).toBeNull();
    expect(grantError({ status: "resting", lineLinked: false }, true)).toMatch(/LINE/);
    expect(grantError({ status: "left", lineLinked: true }, true)).toMatch(/กลับบ้าน/);
    expect(grantError({ status: "left", lineLinked: false }, false)).toBeNull();
    expect(grantError(undefined, false)).toBe("ไม่พบผู้เล่น");
  });
});
