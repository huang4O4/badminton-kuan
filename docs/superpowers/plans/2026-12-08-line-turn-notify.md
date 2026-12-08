# LINE Turn Notification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a team is placed on a court, each of its LINE-friend players gets one LINE push ("🏸 ถึงคิวคุณแล้ว! ไปคอร์ท 5 …"). The organizer switches it on per ก๊วน, it can never use up the free OA quota, and it can never break court assignment.

**Architecture:** The engine's two placement points (`fillCourts` after `claim_queue_team`, `swapPlayer` into a รอเริ่ม game) call `notifyLater()`. That schedules `notifyPlacement()` with Next 16's `after()` (from `next/server`), so it runs once the response is sent. `notifyPlacement` checks the session switch and friend flags, writes the dedupe rows, reserves quota slots through an atomic RPC (and adopts LINE's own numbers, cached for 5 minutes), then pushes one text per granted player. It catches every error. Friend status comes from the LINE Login callback (friendship API; the flag also rides in the player JWT as an optional `friend` claim, so a player row created right after login starts with the right value) and from a signed webhook (`follow` / `unfollow`).

**Tech Stack:** Next.js 16.4.5 (App Router, route handlers, `after`), React 19, Supabase (Postgres, plpgsql RPCs, service_role client), LINE Messaging API + LINE Login v2.1, vitest 4 with in-memory Supabase mocks, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-08-line-turn-notify-design.md` (relative to the repo root)

## Global Constraints

- Monthly limit: `LINE_MONTHLY_LIMIT`, default **290**. A value that is not a positive integer also means 290.
- Month key: `YYYY-MM` in **Asia/Bangkok** time (UTC+7, no DST).
- Env var names, exactly: `LINE_MESSAGING_TOKEN`, `LINE_MESSAGING_SECRET`, `LINE_OA_ID`, `LINE_MONTHLY_LIMIT` (optional). The feature counts as "configured" only when the first three are all non-empty. Otherwise the toggle is hidden, nothing is scheduled, there is no `bot_prompt`, no friend sync, and the webhook returns 404. The webhook returns 404 **iff `!lineConfigured()`** (any one of the 3 vars missing).
- `sessions.line_notify` is **false by default**.
- Only `user.role === "super_admin"` sees or uses the toggle. The server returns 403 to anyone else. `line_notify` is never a helper action.
- Ending a ก๊วน turns it off: `endSession` sets `line_notify = false`, and so does a DB trigger for the pg_cron `auto_close_stale` path. Reopening leaves it off.
- Notifications never throw into the engine. Every LINE or DB error is caught and logged with a `[line]` prefix. No retry loops.
- At most **one message per (match_id, player_id)**. The dedupe row is written **before** sending.
- Only these trigger a send: a successful `claim_queue_team` (all 4 players, in team order A then B) and `swapPlayer` replacing someone in a **not-started** match (only the incoming player). `start_game` sends nothing.
- The migration `supabase/migrations/20261208000018_line_turn_notify.sql` is **run by hand on production Supabase before pushing**, because `SESSION_COLS` will select `line_notify`.
- Thai UI copy, verbatim from the spec: `แจ้งเตือน LINE`, `เดือนนี้ใช้ไป {sent} / {limit} ข้อความ · เพื่อน OA {friends} จาก {players} คน`, `เปิดเฉพาะรอบนี้ · ปิดเองเมื่อจบก๊วน`, `โควต้าเดือนนี้หมดแล้ว แจ้งเตือนหยุดถึงสิ้นเดือน`, `เพิ่มเพื่อน LINE ก๊วน เพื่อรับแจ้งเตือนถึงคิว`.
- Next 16 rule (AGENTS.md): read `node_modules/next/dist/docs/` before writing Next code. `after` is documented in `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md`. It can be used in Route Handlers, runs even if the response errors, and its run time is bounded by the route's max duration. Leave the AGENTS.md block alone (it is re-added by `next dev`).
- Every LINE HTTP call uses `signal: AbortSignal.timeout(4000)` (`LINE_TIMEOUT_MS = 4000`).
- Commit format (every task):
  ```
  **Update 8/12/69**

  - add <...>

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  ```
- Verify with: `pnpm test <file>`, `pnpm test` (full suite), `pnpm lint`, `pnpm exec tsc --noEmit`.

## Review Focus

1. **`after()` throws or misbehaves outside a request scope** (tests, or an unexpected caller), which would break `fillCourts`. `notifyLater` checks `lineConfigured()` first and wraps `after()` in try/catch. Tests: Task 3 `notifyLater does not call after when LINE is not configured` and `notifyLater swallows an after() that throws`; Task 4 `LINE down: fillCourts still fills the court and the after-callback resolves`.
2. **Double send.** A refill and a swap, or two overlapping requests, could notify the same match twice. The dedupe uses `line_notified` upsert with ignore-duplicates, and only the ids that were actually inserted get sent. Test (Task 3): `a second notifyPlacement for the same match sends nothing`. If PostgREST returns all rows instead of only the inserted ones, use the fallback in Open questions (insert per player, treat `23505` as already notified).
3. **Quota overrun or a silent stop.** The plan grants only part of the quota, honours LINE's own lower remaining number, and marks the month exhausted on the monthly-limit error and stops. Tests (Task 3): `quota partly left: only the first N in team order`, `LINE reports less left: adopts LINE's number`, `monthly-limit error marks the month exhausted and stops`. Task 1 mirror tests: `grantSlots`, `adoptedFloor`. A failing LINE quota read still stamps `checked_at` (Task 3 `quota read failing twice -> endpoint fetched once within 5 minutes`), so a LINE outage cannot add a fetch to every placement.
4. **A ก๊วน closed by pg_cron (`auto_close_stale`) keeps `line_notify` on**, so the next night spends quota. The plan adds a BEFORE UPDATE OF status trigger plus the explicit `endSession` patch. Tests: Task 4 `endSession turns line_notify off`; Task 1 has a manual SQL check of the trigger on production after the migration.
5. **Privilege leak.** A normal organizer or a 🛠 helper could toggle notifications or see the usage numbers. Tests: Task 4 route-level `non-super-admin organizer POST line_notify -> 403` and `unconfigured -> 400` (they call `POST` from `src/app/api/sessions/[id]/route.ts`); Task 1 unit `lineToggleError`; Task 3 `lineAdminInfo returns null for a normal organizer`; `tests/helper.test.ts` adds `"line_notify"` to the organizer-only list.

---

### Task 1: Migration and pure quota/message rules

**Files**
- Create: `supabase/migrations/20261208000018_line_turn_notify.sql`
- Create: `src/lib/line-rules.ts` (pure: no `server-only`, no I/O)
- Test: `tests/line-rules.test.ts`

**Interfaces**
- Produces (TS, `src/lib/line-rules.ts`):
  - `export const LINE_DEFAULT_LIMIT = 290;`
  - `export const LINE_SYNC_MS = 5 * 60_000;`
  - `export function bangkokMonth(now: Date): string` returns `"YYYY-MM"`
  - `export function parseLimit(raw: string | undefined | null): number`
  - `export function grantSlots(row: { sent: number; exhausted: boolean } | null, n: number, limit: number): number` (mirrors `reserve_line_push`)
  - `export function adoptedFloor(limit: number, line: { limit: number | null; used: number }): number | null`
  - `export function needsSync(checkedAt: string | null, now: number): boolean`
  - `export function addFriendUrlFor(oaId: string): string`
  - `export function sidesFor(recipientId: string, mps: { player_id: string; team: "A" | "B" }[]): { partner: string[]; opponents: string[] }` (ids)
  - `export function placementText(m: { court: number; partner: string[]; opponents: string[]; waitFor: string[]; url: string }): string` (names)
  - `export function lineToggleError(role: string, configured: boolean): { status: 403 | 400; message: string } | null`
- Produces (SQL): `sessions.line_notify`, `players.line_friend`, tables `line_push_month` and `line_notified`, trigger `sessions_line_notify_off`, RPCs `reserve_line_push(text,int,int) returns int` and `sync_line_usage(text,int,int) returns void`, both granted to service_role only.

Steps:

- [ ] Write the failing test `tests/line-rules.test.ts`:
  ```ts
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
      expect(placementText({ ...base, waitFor: [] })).toBe("🏸 ถึงคิวคุณแล้ว! ไปคอร์ท 5\nคู่กับ บี · เจอ ต้น + เอ\nดูคิว: https://kuan.test/s/abcdefghjk");
      expect(placementText({ ...base, waitFor: ["ปอ", "มิ้น"] })).toBe("🏸 ถึงคิวคุณแล้ว! ไปคอร์ท 5\nคู่กับ บี · เจอ ต้น + เอ\nรอ ปอ, มิ้น เล่นจบก่อนเริ่ม\nดูคิว: https://kuan.test/s/abcdefghjk");
    });
    it("lineToggleError", () => {
      expect(lineToggleError("organizer", true)).toEqual({ status: 403, message: "ไม่มีสิทธิ์" });
      expect(lineToggleError("super_admin", false)).toEqual({ status: 400, message: "ยังไม่ได้ตั้งค่า LINE" });
      expect(lineToggleError("super_admin", true)).toBeNull();
    });
  });
  ```
- [ ] Run `pnpm test tests/line-rules.test.ts`. Expected: FAIL (cannot resolve `../src/lib/line-rules`).
- [ ] Implement `src/lib/line-rules.ts` with the signatures above. Pinned behaviour:
  - `bangkokMonth`: `new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 7)`.
  - `parseLimit`: `/^\d+$/` and `> 0`, otherwise 290.
  - `grantSlots`: `row?.exhausted || n <= 0 ? 0 : Math.min(n, Math.max(limit - (row?.sent ?? 0), 0))`.
  - `adoptedFloor`: `line.limit === null ? null : limit - Math.max(line.limit - line.used, 0)`, clamped to `limit` at most.
  - `needsSync`: `!checkedAt || now - Date.parse(checkedAt) >= LINE_SYNC_MS`.
  - `addFriendUrlFor`: `` `https://line.me/R/ti/p/${encodeURIComponent(id.startsWith("@") ? id : "@" + id)}` ``.
  - `placementText` line order: header, `คู่กับ {partner.join(" + ")} · เจอ {opponents.join(" + ")}`, optional `รอ {waitFor.join(", ")} เล่นจบก่อนเริ่ม`, `ดูคิว: {url}`, joined by `"\n"`.
- [ ] Write the migration `supabase/migrations/20261208000018_line_turn_notify.sql` in the style of `20261208000017_real_court_numbers.sql`: a header comment ("Run ONCE in the Supabase SQL editor before deploying the app version that reads sessions.line_notify"), wrapped in `begin; … commit;`. Body (idempotent where possible):
  ```sql
  alter table public.sessions add column if not exists line_notify boolean not null default false;
  alter table public.players  add column if not exists line_friend boolean not null default false;
  -- players_line_idx on players(line_user_id) already exists (20261109000011)

  create table if not exists public.line_push_month (
    month text primary key check (month ~ '^[0-9]{4}-[0-9]{2}$'),
    sent int not null default 0 check (sent >= 0),
    line_used int,
    checked_at timestamptz,
    exhausted boolean not null default false
  );
  create table if not exists public.line_notified (
    match_id uuid not null references public.matches(id) on delete cascade,
    player_id uuid not null references public.players(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (match_id, player_id)
  );
  alter table public.line_push_month enable row level security;
  alter table public.line_notified enable row level security;
  revoke all on public.line_push_month, public.line_notified from anon, authenticated;

  -- ending a ก๊วน (endSession or pg_cron auto_close_stale) always switches notifications off
  create or replace function public.line_notify_off_on_end() returns trigger
  language plpgsql set search_path = public as $$
  begin new.line_notify := false; return new; end $$;
  drop trigger if exists sessions_line_notify_off on public.sessions;
  create trigger sessions_line_notify_off before update of status on public.sessions
    for each row when (new.status = 'ended') execute function public.line_notify_off_on_end();

  create or replace function public.reserve_line_push(p_month text, p_n int, p_limit int)
  returns int language plpgsql security invoker set search_path = public as $$
  declare v_sent int; v_ex boolean; v_grant int;
  begin
    if p_n is null or p_n <= 0 or p_limit is null or p_limit <= 0 then return 0; end if;
    insert into line_push_month (month) values (p_month) on conflict (month) do nothing;
    select sent, exhausted into v_sent, v_ex from line_push_month where month = p_month for update;
    if v_ex then return 0; end if;
    v_grant := least(p_n, greatest(p_limit - v_sent, 0));
    if v_grant > 0 then update line_push_month set sent = sent + v_grant where month = p_month; end if;
    return v_grant;
  end $$;

  -- LINE's own numbers: own count only ever rises to them. p_floor null = unlimited plan or LINE read failed (no raise);
  -- p_line_used null = LINE read failed (keep the old value). checked_at is always stamped, so a LINE outage is not re-fetched on every placement.
  create or replace function public.sync_line_usage(p_month text, p_floor int, p_line_used int)
  returns void language plpgsql security invoker set search_path = public as $$
  begin
    insert into line_push_month (month) values (p_month) on conflict (month) do nothing;
    update line_push_month
       set sent = greatest(sent, coalesce(p_floor, 0)), line_used = coalesce(p_line_used, line_used), checked_at = now()
     where month = p_month;
  end $$;

  revoke execute on function public.line_notify_off_on_end() from public, anon, authenticated;
  revoke execute on function public.reserve_line_push(text, int, int) from public, anon, authenticated;
  revoke execute on function public.sync_line_usage(text, int, int) from public, anon, authenticated;
  grant execute on function public.reserve_line_push(text, int, int) to service_role;
  grant execute on function public.sync_line_usage(text, int, int) to service_role;
  ```
  At the end of the file, add a commented "check after running" block:
  - `select reserve_line_push('2000-01', 3, 2);` returns 2, a second run returns 0, then `delete from line_push_month where month = '2000-01';`
  - `select sync_line_usage('2000-01', null, null);` creates the row with `line_used` null and `checked_at` set (a failed LINE read is stamped); then delete the row again.
  - `select tgname from pg_trigger where tgname = 'sessions_line_notify_off';` returns 1 row.
- [ ] Run `pnpm test tests/line-rules.test.ts`. Expected: PASS. Run `pnpm exec tsc --noEmit`. Expected: no errors.
- [ ] Commit: `git add supabase/migrations/20261208000018_line_turn_notify.sql src/lib/line-rules.ts tests/line-rules.test.ts`, then `git commit` with the bullets `- add LINE notify migration (line_notify, line_friend, line_push_month, line_notified, reserve/sync RPCs, end trigger)` and `- add pure LINE quota and message rules with tests`.

---

### Task 2: Env and the LINE Messaging client

**Files**
- Modify: `src/lib/env.ts:9-17` (the `env` object; add optional getters, no throwing; add the `opt()` helper next to `req`)
- Modify: `.env.example` (append a `# --- LINE Messaging API (turn notifications; leave empty = feature off) ---` block with the 4 vars and comments)
- Create: `src/lib/line-push.ts`
- Test: `tests/line-push.test.ts`

**Interfaces**
- Consumes: `parseLimit`, `addFriendUrlFor` from `src/lib/line-rules.ts`
- Produces (`src/lib/env.ts`): `opt(name: string): string | null` (trimmed, empty means null), plus getters `lineMessagingToken: string | null`, `lineMessagingSecret: string | null`, `lineOaId: string | null`, `lineMonthlyLimitRaw: string | null`.
- Produces (`src/lib/line-push.ts`, `import "server-only"`):
  - `export const LINE_TIMEOUT_MS = 4000;`
  - `export type PushResult = "sent" | "quota" | "failed";`
  - `export function lineConfigured(): boolean`
  - `export function lineMonthlyLimit(): number`
  - `export function addFriendUrl(): string | null`
  - `export function classifyPush(status: number, body: unknown): PushResult`
  - `export async function pushText(to: string, text: string): Promise<PushResult>` (never throws)
  - `export async function getLineUsage(): Promise<{ limit: number | null; used: number } | null>` (never throws)
  - `export async function getFriendFlag(accessToken: string): Promise<boolean | null>` (never throws)

Steps:

- [ ] Write the failing test `tests/line-push.test.ts`. Mock `server-only` with `vi.mock("server-only", () => ({}))`. In `beforeEach`, set `process.env.LINE_MESSAGING_TOKEN = "tok"`, `LINE_MESSAGING_SECRET = "sec"`, `LINE_OA_ID = "@603hlyhr"`, delete `LINE_MONTHLY_LIMIT`, then `vi.stubGlobal("fetch", fetchMock)`. `fetchMock` routes by URL to queued `Response`s. Tests:
  ```ts
  it("pushText posts one text message with the channel token", async () => {
    respond("/v2/bot/message/push", 200, {});
    expect(await pushText("U1", "hi")).toBe("sent");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.line.me/v2/bot/message/push");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body)).toEqual({ to: "U1", messages: [{ type: "text", text: "hi" }] });
  });
  it("monthly limit -> quota; rate limit / 4xx / network -> failed", async () => {
    expect(classifyPush(429, { message: "You have reached your monthly limit." })).toBe("quota");
    expect(classifyPush(429, { message: "The API rate limit has been exceeded. Try again later." })).toBe("failed");
    expect(classifyPush(400, { message: "Failed to send messages" })).toBe("failed");
    fetchMock.mockRejectedValueOnce(new Error("down"));
    await expect(pushText("U1", "hi")).resolves.toBe("failed");
  });
  it("getLineUsage combines quota + consumption", async () => {
    respond("/v2/bot/message/quota/consumption", 200, { totalUsage: 42 });
    respond("/v2/bot/message/quota", 200, { type: "limited", value: 300 });
    expect(await getLineUsage()).toEqual({ limit: 300, used: 42 });
  });
  it("getLineUsage: unlimited plan -> limit null", async () => {
    respond("/v2/bot/message/quota/consumption", 200, { totalUsage: 42 });
    respond("/v2/bot/message/quota", 200, { type: "none" });
    expect(await getLineUsage()).toEqual({ limit: null, used: 42 });
  });
  it("getLineUsage: any HTTP failure -> null", async () => {
    respond("/v2/bot/message/quota/consumption", 200, { totalUsage: 42 });
    respond("/v2/bot/message/quota", 500, {});
    expect(await getLineUsage()).toBeNull();
  });
  it("getFriendFlag uses the login access token", async () => {
    respond("/friendship/v1/status", 200, { friendFlag: true });
    expect(await getFriendFlag("at")).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.line.me/friendship/v1/status");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer at");
    respond("/friendship/v1/status", 401, {});
    expect(await getFriendFlag("bad")).toBeNull();
  });
  it("configured only with token + secret + OA id", () => {
    expect(lineConfigured()).toBe(true);
    delete process.env.LINE_OA_ID;
    expect(lineConfigured()).toBe(false);
    expect(addFriendUrl()).toBeNull();
  });
  it("monthly limit default 290", () => { expect(lineMonthlyLimit()).toBe(290); process.env.LINE_MONTHLY_LIMIT = "200"; expect(lineMonthlyLimit()).toBe(200); });
  ```
  Note: register the matcher for `/quota/consumption` before `/quota`, or match the exact pathname.
- [ ] Run `pnpm test tests/line-push.test.ts`. Expected: FAIL (module missing).
- [ ] Implement:
  - `env.ts` getters via `opt()`.
  - `line-push.ts`: every fetch passes `signal: AbortSignal.timeout(LINE_TIMEOUT_MS)` and is wrapped in try/catch.
  - `classifyPush`: `status >= 200 && status < 300` gives `"sent"`; `status === 429 && /monthly limit/i.test(String((body as {message?: unknown})?.message ?? ""))` gives `"quota"`; anything else gives `"failed"`.
  - `pushText` reads the error body with `res.json().catch(() => null)` and logs `[line] push failed <status> <message>` (never the token).
  - `getLineUsage` runs `GET https://api.line.me/v2/bot/message/quota` and `GET https://api.line.me/v2/bot/message/quota/consumption` in parallel. `type === "limited"` gives `limit = value`, otherwise `null`. `used = totalUsage`.
  - `getFriendFlag` returns `friendFlag === true` on 2xx, otherwise `null`.
- [ ] Run `pnpm test tests/line-push.test.ts`. Expected: PASS. Run `pnpm exec tsc --noEmit` and `pnpm lint`. Expected: clean.
- [ ] Commit: `git add src/lib/env.ts .env.example src/lib/line-push.ts tests/line-push.test.ts` with bullet `- add LINE Messaging client (push, quota, friendship) and optional env vars`.

---

### Task 3: Notification service (`src/lib/line-notify.ts`)

**Files**
- Create: `src/lib/line-notify.ts`
- Create: `tests/support/fake-db.ts` (shared in-memory Supabase mock, specified below; Tasks 4-6 reuse it)
- Modify: `src/lib/types.ts` (add `LineAdmin` interface; add `lineAdmin?: LineAdmin | null` to `SessionState`, after `serverTime` at line 118)
- Test: `tests/line-notify.test.ts`

**Interfaces**
- Consumes: `db` (`src/lib/db.ts`), `env.siteUrl`, everything in `line-push.ts`, everything in `line-rules.ts`, `busyInMatch` (`src/lib/reservations.ts:27`), `after` from `next/server`, and `type Organizer` from `src/lib/auth.ts` (type-only import).
- Produces:
  - `export interface LineAdmin { sent: number; limit: number; exhausted: boolean; friends: number; players: number }` (types.ts)
  - `export function notifyLater(sessionId: string, matchId: string, playerIds: string[]): void`
  - `export async function notifyPlacement(sessionId: string, matchId: string, playerIds: string[]): Promise<void>` (never rejects)
  - `export async function lineAdminInfo(user: Pick<Organizer, "role">, sessionId: string): Promise<LineAdmin | null>` (never rejects; null when not super_admin, not configured, or on error)
  - `export async function syncFriendOnLogin(accessToken: string | undefined, lineId: string): Promise<boolean | null>` (never rejects; returns the friend flag, or `null` when not configured, no token, LINE error or any exception; on a non-null flag it also updates every `players` row with that `line_user_id`)
  - `export async function setFriend(lineUserId: string, friend: boolean): Promise<void>` (throws on DB error; the webhook catches it)

Algorithm for `notifyPlacement` (all inside one try/catch that logs `[line] notify`):
1. If `!lineConfigured()`, return.
2. Read `sessions.select("line_notify,share_code").eq("id", sessionId).maybeSingle()`. If `line_notify !== true`, return.
3. Read the session's live matches: `matches.select("id,court_no,started,match_players(player_id,team)").eq("session_id", sessionId).eq("status","playing")`. Take the one with `id === matchId`. If it is missing (cancelled or finished before `after` ran), return.
4. `busy = busyInMatch(live, matchId)`. Read `players.select("id,nickname,line_user_id,line_friend").in("id", [all 4 match ids + busy ids])`.
5. `eligible = playerIds` (in the given order), filtered to: still in the match, `line_user_id` set, `line_friend === true`. If empty, return.
6. Dedupe: `line_notified.upsert(eligible.map(id => ({ match_id, player_id: id })), { onConflict: "match_id,player_id", ignoreDuplicates: true }).select("player_id")`. Then `claimed = eligible` filtered to the returned ids, keeping order. If empty, return.
7. `month = bangkokMonth(new Date())`. Read the `line_push_month` row. If `needsSync(row?.checked_at ?? null, Date.now())`, call `u = await getLineUsage()`, then **always** call `rpc("sync_line_usage", ...)`: with `{ p_month, p_floor: adoptedFloor(limit, u), p_line_used: u.used }` when `u` is non-null (`p_floor` may be null for an unlimited plan), and with `{ p_month, p_floor: null, p_line_used: null }` when `u` is null (LINE read failed: only `checked_at` is stamped, the own counter keeps deciding, and the quota endpoints are not hit again for 5 minutes).
8. `granted = rpc("reserve_line_push", { p_month: month, p_n: claimed.length, p_limit: lineMonthlyLimit() })`. Log the skipped ids when `granted < claimed.length`.
9. For the first `granted` of `claimed`, in sequence: `{partner, opponents} = sidesFor(id, match.match_players)`, mapped to nicknames. `waitFor` = nicknames of `busy` without the recipient. `url = ${env.siteUrl}/s/${share_code}`. Then `r = await pushText(line_user_id, placementText(...))`. If `r === "quota"`, run `line_push_month.update({ exhausted: true }).eq("month", month)` and **break**. If `r === "failed"`, log and continue.
- Slots are not refunded on `"failed"`. This is a deliberate, conservative choice: the own count may overstate usage slightly, never understate it.

`notifyLater`: `if (!lineConfigured()) return; try { after(() => notifyPlacement(sessionId, matchId, playerIds)); } catch (e) { console.error("[line] schedule", e); }`

`lineAdminInfo`:
- Return null unless `user.role === "super_admin"` and `lineConfigured()`.
- `sent` and `exhausted` come from this month's row (0 and false if there is none). `limit = lineMonthlyLimit()`.
- `players` = count of `session_players` with `status <> 'left'` in the session. `friends` = those whose `players(line_friend)` is true. Query: `session_players.select("status,players(line_friend)").eq("session_id", id).neq("status","left")`.

`syncFriendOnLogin`:
- If `!lineConfigured()` or there is no token, return `null` (no fetch).
- `f = await getFriendFlag(token)`. If `f !== null`, run `players.update({ line_friend: f }).eq("line_user_id", lineId)` (every organizer's row for that LINE id). Return `f`.
- Wrap everything in try/catch; on any exception log `[line] friend sync` and return `null`.
- The returned flag is what the callback (Task 5) puts into the player JWT, so a `players` row created after this login (`registerPlayer`, Task 4) starts with the right `line_friend`.

`setFriend(lineUserId, friend)`: `players.update({ line_friend: friend }).eq("line_user_id", lineUserId)`; throws on a DB error.

**Shared test helper `tests/support/fake-db.ts`** (created here, in the first task that needs it; new test files only, existing files such as `tests/real-courts.test.ts` stay untouched). Modeled on `tests/real-courts.test.ts:10-82` (`query()`, `rows()`, `rpc`):
- `export function createFakeDb(opts?: { tables?: Record<string, Row[]>; rpc?: Record<string, (args: any) => unknown> })` returns `{ client, rows(table), rpcCalls(name), failTable }`. `client.from(t)` returns a query builder and `client.rpc(name, args)` calls the matching `opts.rpc` handler (and records the args for `rpcCalls`).
- `failTable: string | null` is a settable field. While it equals a table name, every query on that table (select, insert, update, upsert, delete) resolves `{ data: null, error: { message: "fake db error" } }`.
- Query builder: `select`, `insert`, `update`, `delete`, `eq`, `neq`, `in`, `order`, `limit`, `maybeSingle`, `single` as in `real-courts.test.ts`, plus `upsert(rows, { onConflict, ignoreDuplicates })`. With `ignoreDuplicates: true` it inserts only rows whose `onConflict` key columns are new, and a following `.select()` returns **only the inserted rows** (this mirrors the PostgREST behaviour the dedupe relies on; Open questions has the `23505` fallback).
- Tests wire it with `vi.mock("../src/lib/db", () => ({ db: () => fake.client, audit: vi.fn() }))`.

Steps:

- [ ] Write `tests/support/fake-db.ts` as specified above, then the failing test `tests/line-notify.test.ts` on top of it. Its `rpc` map: `reserve_line_push` implemented with `grantSlots` against `rows("line_push_month")` (creating the row if absent, adding the grant to `sent`), and `sync_line_usage` implemented as `sent = Math.max(sent, p_floor ?? 0)`, `line_used = p_line_used ?? line_used`, `checked_at = new Date().toISOString()`, creating the row if absent. Add `beforeEach(() => { vi.clearAllMocks(); pending.length = 0; fake.failTable = null; /* reseed tables, env vars, fetch stub */ })` so the `after` mock, `fetchMock` and the `pending` list do not leak between tests.
  - Mocks: `server-only`, `../src/lib/db` (the fake client), `next/headers`, `next/navigation`, and `vi.mock("next/server", () => ({ after: vi.fn((fn: () => unknown) => void pending.push(fn)) }))`.
  - Env: `NEXT_PUBLIC_SITE_URL=https://kuan.test`, plus the 3 LINE vars.
  - Fetch stub: push returns 200, quota returns `{type:"limited",value:300}`, consumption returns `{totalUsage:0}`.
  - Fixture: session `s1 {line_notify:true, share_code:"abcdefghjk", status:"live"}`. Players `p1..p4` named `A,B,C,D` with `line_user_id U1..U4` and `line_friend:true`. Match `m1 {session_id:"s1", court_no:5, status:"playing", started:false}` with team A = p1,p2 and team B = p3,p4.
  - `pushes()` = parsed push bodies.
  ```ts
  it("sends one message to each of the 4 in team order", async () => {
    await notifyPlacement("s1", "m1", ["p1", "p2", "p3", "p4"]);
    expect(pushes().map((p) => p.to)).toEqual(["U1", "U2", "U3", "U4"]);
    expect(pushes()[0].messages).toEqual([{ type: "text", text: "🏸 ถึงคิวคุณแล้ว! ไปคอร์ท 5\nคู่กับ B · เจอ C + D\nดูคิว: https://kuan.test/s/abcdefghjk" }]);
    expect(rows("line_push_month")[0]).toMatchObject({ month: bangkokMonth(new Date()), sent: 4 });
  });
  it("toggle off -> nothing sent, nothing reserved, no dedupe rows", async () => { /* line_notify false */ expect(pushes()).toEqual([]); expect(rows("line_notified")).toEqual([]); expect(rows("line_push_month")).toEqual([]); });
  it("only LINE friends with a LINE id", async () => { /* p2.line_friend=false, p4.line_user_id=null */ expect(pushes().map((p) => p.to)).toEqual(["U1", "U3"]); expect(rpcCalls("reserve_line_push")[0].p_n).toBe(2); });
  it("a second notifyPlacement for the same match sends nothing", async () => { await notifyPlacement(...); await notifyPlacement(...); expect(pushes()).toHaveLength(4); });
  it("quota partly left: only the first N in team order", async () => { /* row {sent:288, checked_at: new Date().toISOString(), exhausted:false} */ expect(pushes().map((p) => p.to)).toEqual(["U1", "U2"]); expect(rows("line_push_month")[0].sent).toBe(290); });
  it("LINE reports less left: adopts LINE's number", async () => { /* row {sent:10, checked_at:null}; consumption totalUsage 298 */ expect(pushes()).toHaveLength(2); expect(rows("line_push_month")[0]).toMatchObject({ line_used: 298, sent: 290 }); });
  it("monthly-limit error marks the month exhausted and stops", async () => { /* push -> 429 monthly limit */ expect(pushCalls()).toBe(1); expect(rows("line_push_month")[0].exhausted).toBe(true); /* new match m2 -> */ expect(pushCalls()).toBe(1); });
  it("รอเริ่ม with someone still on another court adds the wait line (not for themselves)", async () => { /* m2 started:true court 3 contains p4 */ expect(pushes()[0].messages[0].text).toContain("\nรอ D เล่นจบก่อนเริ่ม\n"); expect(pushes()[3].messages[0].text).not.toContain("รอ "); });
  it("match gone before after() ran -> nothing sent", async () => { /* m1.status = "cancelled" */ expect(pushes()).toEqual([]); });
  it("LINE down: never throws", async () => { fetchMock.mockRejectedValue(new Error("down")); await expect(notifyPlacement("s1", "m1", ["p1","p2","p3","p4"])).resolves.toBeUndefined(); });
  it("DB error: never throws", async () => { fake.failTable = "sessions"; await expect(notifyPlacement("s1", "m1", ["p1", "p2", "p3", "p4"])).resolves.toBeUndefined(); expect(pushes()).toEqual([]); });
  it("quota read failing twice -> endpoint fetched once within 5 minutes", async () => {
    /* quota and consumption GETs respond 500; push 200; fixture also has m2 on another court with 4 friend players p5..p8 */
    await notifyPlacement("s1", "m1", ["p1", "p2", "p3", "p4"]);
    await notifyPlacement("s1", "m2", ["p5", "p6", "p7", "p8"]);
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/v2/bot/message/quota"))).toHaveLength(2); // one quota + one consumption GET, both from the first call
    expect(rpcCalls("sync_line_usage")).toHaveLength(1);
    expect(rpcCalls("sync_line_usage")[0]).toMatchObject({ p_floor: null, p_line_used: null });
    expect(rows("line_push_month")[0].checked_at).not.toBeNull();
    expect(pushes()).toHaveLength(8); // sends still go out on the own counter
  });
  it("notifyLater does not call after when LINE is not configured", () => { delete process.env.LINE_MESSAGING_TOKEN; notifyLater("s1","m1",["p1"]); expect(after).not.toHaveBeenCalled(); });
  it("notifyLater swallows an after() that throws", () => { vi.mocked(after).mockImplementationOnce(() => { throw new Error("outside request scope"); }); expect(() => notifyLater("s1","m1",["p1"])).not.toThrow(); });
  it("lineAdminInfo returns null for a normal organizer", async () => { expect(await lineAdminInfo({ role: "organizer" }, "s1")).toBeNull(); });
  it("lineAdminInfo counts usage and friends (left excluded)", async () => {
    // session_players for p1..p4 waiting + p5 left; p3.line_friend=false; row sent 120
    expect(await lineAdminInfo({ role: "super_admin" }, "s1")).toEqual({ sent: 120, limit: 290, exhausted: false, friends: 3, players: 4 });
  });
  it("syncFriendOnLogin stores friendFlag on every row with that LINE id and returns it", async () => {
    /* two players rows with line_user_id U1 (line_friend false) and one row U9 (false); friendship fetch -> {friendFlag:true} */
    expect(await syncFriendOnLogin("at", "U1")).toBe(true);
    expect(rows("players").filter((p) => p.line_user_id === "U1").every((p) => p.line_friend === true)).toBe(true);
    expect(rows("players").find((p) => p.line_user_id === "U9")!.line_friend).toBe(false);
  });
  it("syncFriendOnLogin: LINE 401 -> rows unchanged and returns null", async () => {
    /* U1 rows line_friend true beforehand; friendship fetch -> 401 */
    expect(await syncFriendOnLogin("bad", "U1")).toBeNull();
    expect(rows("players").filter((p) => p.line_user_id === "U1").every((p) => p.line_friend === true)).toBe(true);
  });
  it("syncFriendOnLogin: undefined token -> fetch not called and returns null", async () => {
    expect(await syncFriendOnLogin(undefined, "U1")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("syncFriendOnLogin: DB error -> returns null, no throw", async () => { fake.failTable = "players"; await expect(syncFriendOnLogin("at", "U1")).resolves.toBeNull(); });
  it("setFriend updates every row with that LINE id (webhook follow / unfollow)", async () => {
    await setFriend("U1", true); /* every U1 row true, U9 untouched */
    await setFriend("U1", false); /* every U1 row false */
  });
  it("setFriend throws on a DB error", async () => { fake.failTable = "players"; await expect(setFriend("U1", true)).rejects.toThrow(); });
  ```
- [ ] Run `pnpm test tests/line-notify.test.ts`. Expected: FAIL (module missing).
- [ ] Implement `src/lib/line-notify.ts` (`import "server-only"`) per the algorithm above. Add `LineAdmin` and `SessionState.lineAdmin?` to `src/lib/types.ts`.
- [ ] Run `pnpm test tests/line-notify.test.ts`. Expected: PASS. Then `pnpm test` (full suite). Expected: all previous suites still pass. Then `pnpm exec tsc --noEmit`.
- [ ] Commit: `git add src/lib/line-notify.ts src/lib/types.ts tests/line-notify.test.ts tests/support/fake-db.ts` with bullet `- add LINE turn notification service (dedupe, quota guard, never throws)`, `- add shared in-memory Supabase test helper`.

---

### Task 4: Engine hooks, toggle action, end-of-session reset, new-row friend flag, organizer usage in state

**Files**
- Modify: `src/lib/engine.ts`
  - `:18` `SESSION_COLS`: add `line_notify` after `auto_start`.
  - `:200` `buildState`: add `line_notify: sessionRow.line_notify === true,` after `auto_start`.
  - `:279` `fillCourts`: right after `filled.push(court);` (line 279) add `notifyLater(sessionId, matchId, ids);`. `ids` is already `[...split.teamA, ...split.teamB]` from line 271.
  - `:470-501` `swapPlayer`: right after the `if (!moved.length) { … }` block (line ~494) add `if (live.started === false) notifyLater(sessionId, matchId, [inPlayerId]);`. It must come before the `stillOnCourt` early return. It is not called on the same-match team switch path (lines 476-481).
  - `:411-414`: add `export async function setLineNotify(sessionId: string, on: boolean): Promise<void>`, which only updates `sessions.line_notify` and does **not** fill courts.
  - `:673` `endSession`: change to `.update({ status: "ended", line_notify: false })`.
  - `addSelf` (~`:616` insert) and `registerPlayer` (~`:770` insert) own the **new-row friend flag**; Task 4 is the single owner of these engine insert edits. The inserted `players` row gets `line_friend: await friendForNewRow(lineUserId, claim)`. `friendForNewRow(lineUserId: string, claim?: boolean): Promise<boolean>` is a small local (non-exported) helper in engine.ts: `claim === true`, or `true` if any existing `players` row with the same `line_user_id` (any organizer) has `line_friend = true` (`select("id").eq("line_user_id", id).eq("line_friend", true).limit(1)`). `registerPlayer` passes `account.friend` (the JWT claim, Task 5). `addSelf` passes nothing (organizer sessions carry no friend claim), so it only inherits. The helper uses `db()` directly, not `line-notify`, so the `line-notify` mock in the tests does not hide it.
- Modify: `src/lib/types.ts:70` (`SessionInfo.auto_start`): add `line_notify: boolean;` after `auto_start` with the doc comment `/** แจ้งเตือน LINE on for this round (off by default; switched off when the ก๊วน ends) */`.
- Modify: `src/app/api/sessions/[id]/route.ts`
  - Add `case "line_notify":` after the `auto_start` case (lines 46-48): `const err = lineToggleError(user.role, lineConfigured()); if (err) throw new HttpError(err.status, err.message); await engine.setLineNotify(id, Boolean(b.on)); await audit(user, "line_notify", id, { on: Boolean(b.on) }); break;`.
  - Add a local `const withLine = async (st: SessionState) => ({ ...st, lineAdmin: await lineAdminInfo(user, id) })` and use it at all four JSON returns: GET line 12, runCourtAction line 26, add_self line 66, final line 74.
- Modify: `src/app/sessions/[id]/page.tsx:26-27`: `const [state, self, lineAdmin] = await Promise.all([buildState(row), organizerSelf(user, row), lineAdminInfo(user, id)]);` then `initial={{ ...state, lineAdmin }}`.
- Test: create `tests/line-hooks.test.ts`, `tests/line-hooks-real.test.ts` and `tests/line-toggle-route.test.ts`; modify `tests/helper.test.ts:10` (add `"line_notify"` to the organizer-only list).

**Interfaces**
- Consumes: `notifyLater` and `lineAdminInfo` (Task 3), `lineConfigured` (Task 2), `lineToggleError` (Task 1), `createFakeDb` (Task 3, `tests/support/fake-db.ts`), `LineProfile.friend?` (declared in Task 5; add that optional field to `LineProfile` in `src/lib/player-flow.ts` in this task if Task 5 has not landed, Task 5 then only wires it).
- Produces: `setLineNotify(sessionId: string, on: boolean): Promise<void>`; `SessionInfo.line_notify: boolean`; organizer API responses carry `lineAdmin: LineAdmin | null`. The public share and helper responses never carry `lineAdmin`.

Steps:

- [ ] Write the failing test `tests/line-hooks.test.ts`. Build the db with `createFakeDb` (Task 3 helper; its `rpc` map gets the `claim_queue_team` branch modeled on `tests/real-courts.test.ts:56-82`), with a `setup()` helper like the one in that file, and `beforeEach(() => vi.clearAllMocks())`. Add `vi.mock("../src/lib/line-notify", () => ({ notifyLater: vi.fn(), lineAdminInfo: vi.fn(async () => null) }))`.
  ```ts
  it("fillCourts notifies the 4 of each claimed match", async () => {
    setup([5, 6], [], 8);
    const filled = await fillCourts("s1");
    expect(filled).toEqual([5, 6]);
    expect(notifyLater).toHaveBeenCalledTimes(2);
    for (const [sid, mid, ids] of vi.mocked(notifyLater).mock.calls) {
      expect(sid).toBe("s1");
      expect([...ids].sort()).toEqual(rows("match_players").filter((x) => x.match_id === mid).map((x) => x.player_id).sort());
    }
  });
  it("a refused claim notifies nobody", async () => { /* rpc claim_queue_team -> null */ expect(notifyLater).not.toHaveBeenCalled(); });
  it("swap into a รอเริ่ม game notifies only the incoming player", async () => { /* m1 started:false; pIn waiting */ await swapPlayer("s1", M1, OUT, IN); expect(notifyLater).toHaveBeenCalledWith("s1", M1, [IN]); expect(notifyLater).toHaveBeenCalledTimes(1); });
  it("swap into a started game notifies nobody", async () => { /* m1 started:true */ expect(notifyLater).not.toHaveBeenCalled(); });
  it("team switch on the same court notifies nobody", async () => { /* in player already in m1 on the other team */ expect(notifyLater).not.toHaveBeenCalled(); });
  it("endSession turns line_notify off", async () => { session().line_notify = true; await endSession("s1"); expect(session().line_notify).toBe(false); });
  it("setLineNotify only flips the flag", async () => { await setLineNotify("s1", true); expect(session().line_notify).toBe(true); expect(notifyLater).not.toHaveBeenCalled(); });
  it("buildState exposes line_notify", async () => { session().line_notify = true; expect((await state()).session.line_notify).toBe(true); });
  it("registerPlayer after a friend login -> new row line_friend true", async () => { /* no players row for U1 yet */ await registerPlayer(CODE, { lineId: "U1", name: "a", picture: null, friend: true }, { nickname: "A", level: LEVEL }); expect(rows("players").find((p) => p.line_user_id === "U1")!.line_friend).toBe(true); });
  it("registerPlayer without the claim and no friend row -> line_friend false", async () => { /* account.friend undefined, no other U1 row */ expect(rows("players").find((p) => p.line_user_id === "U1")!.line_friend).toBe(false); });
  it("registerPlayer inherits line_friend from another organizer's row with the same LINE id", async () => { /* existing row { organizer_id: "o2", line_user_id: "U1", line_friend: true }; account.friend undefined; registering under o1 */ expect(rows("players").find((p) => p.organizer_id === "o1" && p.line_user_id === "U1")!.line_friend).toBe(true); });
  it("addSelf inherits line_friend from an existing row with the user's LINE id", async () => { /* existing row for o2 with U1 true; organizer o1 has line_user_id U1 */ expect(newRow.line_friend).toBe(true); });
  it("a webhook follow (setFriend) still flips an existing row later", async () => { /* this file mocks line-notify, so call the real one via vi.importActual("../src/lib/line-notify"): row false -> await setFriend("U1", true) -> true */ });
  ```
  The "LINE down" test goes in `tests/line-hooks-real.test.ts`: same `createFakeDb` setup, but **no** `line-notify` mock; mock only `server-only`, `../src/lib/db`, `next/server` (`{ after: vi.fn((fn: () => unknown) => void pending.push(fn)) }`), set the 3 LINE env vars and `NEXT_PUBLIC_SITE_URL`, and make `fetch` reject:
  ```ts
  it("LINE down: fillCourts still fills the court and the after-callback resolves", async () => {
    // fixture as in real-courts setup(): s1 live with line_notify true, court_numbers [5], 4 waiting players (friends with LINE ids) with levels
    expect(await fillCourts("s1")).toEqual([5]);
    expect(pending).toHaveLength(1);
    await expect(Promise.resolve(pending[0]())).resolves.toBeUndefined();
  });
  ```
  Swap tests need real UUIDs (`assertId`), valid hex only, for example `"11111111-1111-4111-8111-111111111111"` (match), `"...-111111111112"` (out player), `"...-111111111113"` (in player). No letters outside `0-9a-f`.
  The `lineToggleError` unit is covered in Task 1; the route wiring is tested here at route level, in `tests/line-toggle-route.test.ts`. It imports `POST` from `src/app/api/sessions/[id]/route.ts` (the route's switch calls `lineToggleError(user.role, lineConfigured())` inline, so the handler is the unit under test). Mocks: `server-only`; `@/lib/auth` keeping the real `HttpError` and `handleApiError` (via `vi.importActual`) with `apiUser: async () => user` and `assertSameOrigin: () => {}`; `@/lib/engine` with `getOwnedSession: async () => ({ id: "s1", status: "live" })`, `runCourtAction: async () => false`, `setLineNotify: vi.fn()`, `stateBySessionId: async () => ({})`; `@/lib/db` with `audit: vi.fn()`; `@/lib/line-notify` with `lineAdminInfo: async () => null`. `beforeEach`: `vi.clearAllMocks()` and set the 3 LINE env vars.
  ```ts
  const call = (type: string, on: boolean) => POST(new Request("https://kuan.test/api/sessions/s1", { method: "POST", body: JSON.stringify({ type, on }) }), { params: Promise.resolve({ id: "s1" }) });
  it("non-super-admin organizer POST line_notify -> 403 and nothing changes", async () => { user = { role: "organizer" }; expect((await call("line_notify", true)).status).toBe(403); expect(engine.setLineNotify).not.toHaveBeenCalled(); });
  it("super admin with LINE not configured -> 400", async () => { user = { role: "super_admin" }; delete process.env.LINE_OA_ID; expect((await call("line_notify", true)).status).toBe(400); expect(engine.setLineNotify).not.toHaveBeenCalled(); });
  it("super admin configured -> 200 and setLineNotify(s1, true)", async () => { user = { role: "super_admin" }; expect((await call("line_notify", true)).status).toBe(200); expect(engine.setLineNotify).toHaveBeenCalledWith("s1", true); });
  ```
  In `tests/helper.test.ts:10`, add `"line_notify"` to the array.
- [ ] Run `pnpm test tests/line-hooks.test.ts tests/line-hooks-real.test.ts tests/line-toggle-route.test.ts tests/helper.test.ts`. Expected: FAIL for the new tests (`setLineNotify` is not exported; `notifyLater` is not called; the `line_notify` case is missing; new rows get no `line_friend`). The `tests/helper.test.ts` change is **PASS (regression guard)**: the helper route already rejects unknown action types, so adding `"line_notify"` to its organizer-only list passes from the start and only guards the future.
- [ ] Implement the engine, types, route and page changes listed above. Import `notifyLater` from `./line-notify` in engine.ts.
- [ ] Run `pnpm test` (full suite; existing engine suites must still pass, since `lineConfigured()` is false in tests). Expected: PASS. Then `pnpm exec tsc --noEmit` and `pnpm lint`. Expected: clean.
- [ ] Commit: `git add src/lib/engine.ts src/lib/types.ts src/lib/player-flow.ts "src/app/api/sessions/[id]/route.ts" "src/app/sessions/[id]/page.tsx" tests/line-hooks.test.ts tests/line-hooks-real.test.ts tests/line-toggle-route.test.ts tests/helper.test.ts` with bullets `- add LINE notify hooks on court placement and swap into รอเริ่ม`, `- add super-admin line_notify toggle action and usage numbers in organizer state`, `- add line_notify reset on endSession`, `- set line_friend on new player rows (JWT claim or inherited from the same LINE id)`.

---

### Task 5: LINE Login, add-friend prompt and friend status

**Files**
- Modify: `src/app/api/auth/line/login/route.ts:21`: after `nonce`, add `if (lineConfigured()) url.searchParams.set("bot_prompt", "aggressive");` (organizer and player logins both).
- Modify: `src/lib/player-flow.ts:19-23` (`LineProfile`): add `friend?: boolean;` with the comment `/** LINE OA friend flag read at login (undefined = unknown) */` (skip if Task 4 already added it).
- Modify: `src/lib/player-auth.ts`: `createPlayerToken(p: LineProfile)` adds the claim `friend: p.friend` only when `p.friend !== undefined` (the token stays unchanged when the flag is unknown); `getPlayerAccount()` returns `friend: typeof payload.friend === "boolean" ? payload.friend : undefined`. Old cookies without the claim still verify.
- Modify: `src/app/api/auth/line/callback/route.ts`
  - `:36`: tokens type becomes `{ id_token?: string; access_token?: string }`.
  - After `:49` (`const picture = …`), before the `flow.kind === "player"` branch: `const friend = await syncFriendOnLogin(tokens.access_token, lineId);` (`boolean | null`). In the player branch, `createPlayerToken({ lineId, name, picture, friend: friend ?? undefined })`. It is inline (not `after`) so the share page shows the correct hint right after the redirect; it never throws and has a 4 s timeout.
  - The `friendship_status_changed` query param is ignored; the status is always read.
- Test: `tests/line-notify.test.ts` already covers `syncFriendOnLogin` (Task 3). Add `tests/line-login.test.ts` for the authorize URL and `tests/player-auth-friend.test.ts` for the claim round trip. The new-row `line_friend` behaviour (`registerPlayer` / `addSelf`) is owned and tested in Task 4.

**Interfaces**
- Consumes: `lineConfigured` (Task 2), `syncFriendOnLogin` (Task 3, returns `boolean | null`).
- Produces: `LineProfile.friend?: boolean`; the optional `friend` claim in the player JWT; `getPlayerAccount()` returns it (read by Task 4's `registerPlayer`).

Steps:

- [ ] Write the failing test `tests/line-login.test.ts`. Mock `server-only`. Mock `next/headers` with `cookies: async () => ({ set: vi.fn() })`. Set `LINE_CHANNEL_ID=1`, `NEXT_PUBLIC_SITE_URL=https://kuan.test`, and the 3 LINE vars. Import `GET` from `../src/app/api/auth/line/login/route`.
  ```ts
  it("adds bot_prompt=aggressive when LINE notify is configured", async () => {
    const res = await GET(new NextRequest("https://kuan.test/api/auth/line/login?player=abcdefghjk"));
    expect(new URL(res.headers.get("location")!).searchParams.get("bot_prompt")).toBe("aggressive");
  });
  it("no bot_prompt when not configured", async () => { delete process.env.LINE_OA_ID; /* ... */ expect(...get("bot_prompt")).toBeNull(); });
  ```
  `tests/player-auth-friend.test.ts` (mock `server-only`; `next/headers` `cookies` returns a store whose `get` yields the token just created; `SESSION_SECRET` set):
  ```ts
  it("friend claim round-trips", async () => { /* createPlayerToken({ lineId: "U1", name: "a", picture: null, friend: true }) then getPlayerAccount() */ expect(account).toMatchObject({ lineId: "U1", friend: true }); });
  it("no claim -> friend undefined (old cookies still work)", async () => { /* createPlayerToken without friend */ expect(account!.friend).toBeUndefined(); });
  ```
- [ ] Run `pnpm test tests/line-login.test.ts`. Expected: FAIL (`bot_prompt` is null).
- [ ] Implement both route edits.
- [ ] Run `pnpm test tests/line-login.test.ts tests/player-auth-friend.test.ts tests/line-notify.test.ts`. Expected: PASS. Then `pnpm exec tsc --noEmit` and `pnpm lint`.
- [ ] Commit: `git add src/app/api/auth/line/login/route.ts src/app/api/auth/line/callback/route.ts src/lib/player-auth.ts src/lib/player-flow.ts tests/line-login.test.ts tests/player-auth-friend.test.ts` with bullets `- add LINE add-friend prompt on login and store OA friend status`, `- carry the OA friend flag in the player JWT for new rows`.

---

### Task 6: Webhook `/api/line/webhook`

**Files**
- Create: `src/lib/line-webhook.ts` (pure helpers; Node `crypto`)
- Create: `src/app/api/line/webhook/route.ts`
- Test: `tests/line-webhook.test.ts`

**Interfaces**
- Produces:
  - `export function verifyLineSignature(secret: string, rawBody: string, signature: string | null): boolean`
  - `export function friendEvents(body: unknown): { userId: string; friend: boolean }[]` (`follow` is true, `unfollow` is false; source must be `{ type: "user", userId: string }`; everything else is ignored)
  - Route: `export async function POST(req: Request): Promise<Response>`
- Consumes: `lineConfigured` (Task 2), `env.lineMessagingSecret` (Task 2), `setFriend` (Task 3, mocked in the route test, so `tests/support/fake-db.ts` is not needed here).

Signature check (pinned):
```ts
import { createHmac, timingSafeEqual } from "node:crypto";
export function verifyLineSignature(secret: string, rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const want = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const got = Buffer.from(signature, "base64");
  return got.length === want.length && timingSafeEqual(got, want);
}
```
Route behaviour, in order:
1. If `!lineConfigured()` (any of the 3 vars missing), return `404`. Then read the secret from `env.lineMessagingSecret`.
2. `raw = await req.text()`. Never call `req.json()` before verifying.
3. If the signature is invalid, return `401` with an empty body.
4. `JSON.parse` inside try. On failure, return `200`.
5. For each `friendEvents` entry, run `await setFriend(userId, friend)` inside its own try/catch and log `[line] webhook`.
6. Always return `new Response(null, { status: 200 })` when the signature is valid. This includes the console's Verify request with `events: []`.
- No `assertSameOrigin` (LINE's servers call it).

Steps:

- [ ] Write the failing test `tests/line-webhook.test.ts`. Mock `server-only`, and mock `../src/lib/line-notify` with `{ setFriend: vi.fn() }`. `beforeEach`: `vi.clearAllMocks()` and set all 3 vars (`LINE_MESSAGING_TOKEN="tok"`, `LINE_MESSAGING_SECRET="sec"`, `LINE_OA_ID="@603hlyhr"`). Helper: `sign = (b: string) => createHmac("sha256", "sec").update(b).digest("base64")`.
  ```ts
  it("verifyLineSignature accepts the right HMAC only", () => {
    const b = '{"events":[]}';
    expect(verifyLineSignature("sec", b, sign(b))).toBe(true);
    expect(verifyLineSignature("sec", b + " ", sign(b))).toBe(false);
    expect(verifyLineSignature("sec", b, null)).toBe(false);
    expect(verifyLineSignature("sec", b, "AAAA")).toBe(false);
  });
  it("friendEvents maps follow/unfollow from users only", () => {
    expect(friendEvents({ events: [
      { type: "follow", source: { type: "user", userId: "U1" } },
      { type: "unfollow", source: { type: "user", userId: "U2" } },
      { type: "message", source: { type: "user", userId: "U3" } },
      { type: "follow", source: { type: "group", groupId: "G" } },
    ] })).toEqual([{ userId: "U1", friend: true }, { userId: "U2", friend: false }]);
    expect(friendEvents(null)).toEqual([]);
  });
  it("POST: valid follow -> 200 and setFriend(U1, true)", async () => { const b = JSON.stringify({ events: [{ type: "follow", source: { type: "user", userId: "U1" } }] }); const res = await POST(new Request("https://kuan.test/api/line/webhook", { method: "POST", body: b, headers: { "x-line-signature": sign(b) } })); expect(res.status).toBe(200); expect(setFriend).toHaveBeenCalledWith("U1", true); });
  it("POST: verify button (events: []) -> 200 and setFriend not called", async () => { const b = JSON.stringify({ events: [] }); const res = await POST(new Request("https://kuan.test/api/line/webhook", { method: "POST", body: b, headers: { "x-line-signature": sign(b) } })); expect(res.status).toBe(200); expect(setFriend).not.toHaveBeenCalled(); });
  it("POST: bad signature -> 401, nothing stored", async () => { expect(res.status).toBe(401); expect(setFriend).not.toHaveBeenCalled(); });
  it("POST: DB error still 200", async () => { vi.mocked(setFriend).mockRejectedValueOnce(new Error("db")); expect(res.status).toBe(200); });
  it("POST: LINE not configured (secret missing) -> 404", async () => { delete process.env.LINE_MESSAGING_SECRET; expect(res.status).toBe(404); expect(setFriend).not.toHaveBeenCalled(); });
  it("POST: LINE not configured (OA id missing, secret present) -> 404", async () => { delete process.env.LINE_OA_ID; expect(res.status).toBe(404); });
  ```
- [ ] Run `pnpm test tests/line-webhook.test.ts`. Expected: FAIL (modules missing).
- [ ] Implement `src/lib/line-webhook.ts` and the route.
- [ ] Run `pnpm test tests/line-webhook.test.ts`. Expected: PASS. Then `pnpm exec tsc --noEmit` and `pnpm lint`.
- [ ] Commit: `git add src/lib/line-webhook.ts src/app/api/line/webhook/route.ts tests/line-webhook.test.ts` with bullet `- add signed LINE webhook for follow/unfollow friend status`.

---

### Task 7: UI (organizer toggle and player add-friend hint)

**Files**
- Modify: `src/lib/types.ts:122-129` (`Viewer`): `player: { playerId: string; nickname: string; level: string | null; lineFriend: boolean } | null;` and add `addFriendUrl: string | null;` with the comment `/** LINE OA add-friend link (null = LINE notify not configured) */`.
- Modify: `src/lib/engine.ts:727-741` (`viewerFor`):
  - `none` gets `addFriendUrl: addFriendUrl()` (import from `./line-push`).
  - The players select becomes `"id,nickname,level,level_session_id,line_friend"`.
  - The returned player gets `lineFriend: p.line_friend === true`.
- Modify: `src/app/sessions/[id]/session-app.tsx`, right after the auto_start block (lines 118-122). Add a block shown when `!helper && s.status !== "ended" && st.lineAdmin`. This includes `scheduled`, so the organizer can switch it on before เริ่ม and the first deal at start is covered.
  - A `tog` button: `onClick={() => act({ type: "line_notify", on: !s.line_notify })}`, `aria-pressed={s.line_notify}`, label `แจ้งเตือน LINE`, `<span className={`sw${s.line_notify ? " on" : ""}`} />`, then `เปิด` / `ปิด`. `disabled={busy}`.
  - `<p>` usage line: `เดือนนี้ใช้ไป {sent} / {limit} ข้อความ · เพื่อน OA {friends} จาก {players} คน`.
  - `<p>` exhausted line, only when `lineAdmin.exhausted || lineAdmin.sent >= lineAdmin.limit`: `โควต้าเดือนนี้หมดแล้ว แจ้งเตือนหยุดถึงสิ้นเดือน`.
  - `<p>` hint: `เปิดเฉพาะรอบนี้ · ปิดเองเมื่อจบก๊วน`.
  - Match the auto_start toggle's styling in the `.top` band. Text must stay readable on that background.
- Modify: `src/app/s/[code]/public-view.tsx`
  - In `PublicView` (after line 24): `const friendUrl = me && !me.lineFriend && st.session.line_notify ? viewer.addFriendUrl : null;`
  - Pass `friendUrl={friendUrl}` to `MeBar` (line 136), and add `friendUrl: string | null` to MeBar's props type (line 243).
  - In MeBar, after the `.me-status` div (line 278-281): `{friendUrl && <a className="mut" href={friendUrl} target="_blank" rel="noopener noreferrer" style={{ display: "block", textAlign: "center", marginTop: 8 }}>เพิ่มเพื่อน LINE ก๊วน เพื่อรับแจ้งเตือนถึงคิว</a>}`
- Test: extend `tests/line-hooks.test.ts` for `viewerFor`.

**Interfaces**
- Consumes: `SessionInfo.line_notify`, `SessionState.lineAdmin`, `addFriendUrl()`.
- Produces: `Viewer.player.lineFriend`, `Viewer.addFriendUrl`.

Steps:

- [ ] Write the failing tests in `tests/line-hooks.test.ts`. Mock `../src/lib/line-push` with `{ addFriendUrl: () => "https://line.me/R/ti/p/%40603hlyhr" }`.
  ```ts
  it("viewerFor carries the add-friend link and the player's friend flag", async () => {
    // sessions s1 share_code CODE; players {id:P1, organizer_id:o1, line_user_id:"U1", line_friend:false}
    const v = await viewerFor(CODE, { lineId: "U1", name: "a", picture: null }, null);
    expect(v.addFriendUrl).toBe("https://line.me/R/ti/p/%40603hlyhr");
    expect(v.player).toMatchObject({ playerId: P1, lineFriend: false });
  });
  ```
- [ ] Run `pnpm test tests/line-hooks.test.ts`. Expected: FAIL (`addFriendUrl` undefined, `lineFriend` missing).
- [ ] Implement the types, `viewerFor`, session-app and public-view changes.
- [ ] Run `pnpm test`, `pnpm exec tsc --noEmit` and `pnpm lint`. Expected: all clean.
- [ ] Manual check (Next 16: `pnpm dev`, needs the local env with the 3 LINE vars):
  - As super admin, the toggle shows on a live ก๊วน with the usage line, and flips เปิด/ปิด.
  - A non-super organizer and the 🛠 `/s/[code]/manage` page show no toggle.
  - With `LINE_OA_ID` unset, the toggle is hidden.
  - On the share page, as a non-friend player with the switch on, the hint link shows. It is hidden when the switch is off or `line_friend` is true.
- [ ] Commit: `git add src/lib/types.ts src/lib/engine.ts "src/app/sessions/[id]/session-app.tsx" "src/app/s/[code]/public-view.tsx" tests/line-hooks.test.ts` with bullets `- add แจ้งเตือน LINE toggle with monthly usage for the super admin`, `- add add-friend hint on the player status card`.

---

### Task 8: Setup checklist doc

**Files**
- Create: `docs/line-notify-setup.md` (Thai, a checklist for the organizer)

Steps (no tests; documentation only):

- [ ] Write `docs/line-notify-setup.md` with these numbered items:
  0. **Check first**: the OA's Messaging API channel and the existing LINE Login channel are under the **same provider** (LINE Developers console). If they are not: stop. A provider change breaks existing logins and is a separate project.
  1. LINE Login channel, Basic settings: **Linked OA** = this OA (needed for `bot_prompt=aggressive`).
  2. Messaging API channel: issue a **long-lived channel access token** (→ `LINE_MESSAGING_TOKEN`) and copy the **Channel secret** (→ `LINE_MESSAGING_SECRET`). Copy the OA **basic ID**, e.g. `@603hlyhr` (→ `LINE_OA_ID`).
  3. Webhook URL `https://<site>/api/line/webhook`: turn **Use webhook** on, then press **Verify** (expect success, which is a 200).
  4. LINE OA Manager: turn off auto-reply / greeting messages if they are not wanted. Replies are free, but greetings can confuse players. Confirm the monthly free quota number for the Thai plan (expected 300). If it is lower, set `LINE_MONTHLY_LIMIT` below it.
  5. Run `supabase/migrations/20261208000018_line_turn_notify.sql` by hand in the production Supabase SQL editor, then run the check queries at the bottom of that file.
  6. Vercel env (Production): add the 3 vars (and optionally `LINE_MONTHLY_LIMIT`, default 290). Redeploy.
  7. Players: log in again on the share page (the add-friend screen appears) or add the OA by QR. The organizer sees `เพื่อน OA x จาก y คน`.
  8. On busy nights, switch on `แจ้งเตือน LINE` on the ก๊วน page. It switches itself off when the ก๊วน ends. Broadcasts from OA Manager use the same quota.
- [ ] Commit: `git add docs/line-notify-setup.md` with bullet `- add LINE turn notification setup checklist`.

---

## Final verification (after Task 8)

- [ ] `pnpm test` (all suites), `pnpm lint`, `pnpm exec tsc --noEmit`: all clean.
- [ ] Reminder before pushing: the migration must already be applied on production.

## Open questions (unverified, confirm with a researcher before or during Tasks 2-3)

- The exact LINE error body for the exhausted monthly quota. The plan assumes HTTP 429 with a message matching `/monthly limit/i`, and that the rate limit is a different 429 message. Any other error counts as "failed", so a wrong guess only means the month is not marked exhausted; the own counter still stops sends at the limit.
- Whether pushes to a user who blocked the OA return an error, and whether they count toward the quota. The plan does not refund slots, which is conservative.
- Which time zone LINE uses for the monthly quota reset for Thai OAs. The plan uses Asia/Bangkok per the spec. If LINE resets on JST, the first 2 hours of the 1st could be off by one month boundary; the LINE usage sync corrects the count within 5 minutes.
- Whether PostgREST `upsert(..., { ignoreDuplicates: true }).select()` returns only the newly inserted rows. The plan relies on this for dedupe. If it does not, fall back to one `insert` per player and treat error code `23505` as "already notified". The plan keeps `upsert(..., { ignoreDuplicates: true }).select("player_id")` as the primary dedupe; the fallback is only needed if the real PostgREST behaves differently from `tests/support/fake-db.ts`.
