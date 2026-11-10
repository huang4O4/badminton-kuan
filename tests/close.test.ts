import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildHistory, pickFromEveryone, type QueuePlayer } from "../src/lib/pairing";
import { requeueAtStart } from "../src/lib/queue-reset";
import { statusAfterClose } from "../src/lib/ready";
import { pickNext } from "../src/lib/team-queue";

// before ปิดก๊วน: a, b พร้อม; c, d กำลังเล่น; e, f on a รอเริ่ม court (status playing too); g ไม่พร้อม; h left
const before: QueuePlayer[] = [
  { playerId: "a", points: 1, status: "waiting", gamesPlayed: 2, queuedAt: 1 },
  { playerId: "b", points: 2, status: "waiting", gamesPlayed: 1, queuedAt: 2 },
  { playerId: "c", points: 3, status: "playing", busy: true, gamesPlayed: 1, queuedAt: 3 },
  { playerId: "d", points: 4, status: "playing", busy: true, gamesPlayed: 1, queuedAt: 4 },
  { playerId: "e", points: 1, status: "playing", gamesPlayed: 0, queuedAt: 5 },
  { playerId: "f", points: 2, status: "playing", gamesPlayed: 0, queuedAt: 6 },
  { playerId: "g", points: 3, status: "resting", gamesPlayed: 0, queuedAt: 7 },
  { playerId: "h", points: 4, status: "left", gamesPlayed: 3, queuedAt: 8 },
];
const close = (ps: QueuePlayer[]) => ps.map((p) => ({ ...p, status: statusAfterClose(p.status), busy: false }));

describe("ปิดก๊วน resets พร้อม", () => {
  it("พร้อม, กำลังเล่น and รอเริ่ม become ไม่พร้อม; left stays left", () => {
    expect(close(before).map((p) => p.status)).toEqual(["resting", "resting", "resting", "resting", "resting", "resting", "resting", "left"]);
  });

  it("reopen starts with everyone ไม่พร้อม: no wait clocks to restart and nobody goes on court", () => {
    const after = close(before);
    expect(requeueAtStart(after.map((p) => ({ id: p.playerId, status: p.status, queuedAt: new Date(p.queuedAt).toISOString() })), Date.now())).toEqual([]);
    expect(pickNext(after, [], buildHistory([]))).toBeNull();
    expect(pickFromEveryone(after, new Set(), buildHistory([]))).toBeNull();
    // without the reset, the leftover พร้อม + busy players would already fill a court
    expect(pickFromEveryone(before, new Set(), buildHistory([]))).not.toBeNull();
  });

  it("auto-close (pg_cron) does the same reset, skipping left", () => {
    const sql = readFileSync(new URL("../supabase/migrations/20261110000013_close_resets_ready.sql", import.meta.url), "utf8");
    const fn = sql.slice(sql.indexOf("create or replace function public.auto_close_stale"), sql.indexOf("$$;"));
    expect(fn).toMatch(/update sessions set status = 'ended'[^;]*;\s*update session_players set status = 'resting' where session_id = s\.id and status <> 'left';/);
  });
});
