# แจ้งเตือนถึงคิวทาง LINE (LINE turn notification) — design

Date: 2026-12-08 · Status: builder-checked, waiting for approval

## Intent

On busy nights (about 12–15 players, 19:00–21:00, 2–3 nights a month) players should not have to keep the share page open to know when they are up. When a player is put on a court, the app sends them a LINE message such as "🏸 ถึงคิวคุณแล้ว! ไปคอร์ท 5". It must cost nothing: the organizer stays on LINE's free Official Account plan.

## Goals

- When a team is placed on a court (รอเริ่ม or straight into play), each of its 4 players who can receive LINE messages gets one message naming the court, partner and opponents, plus a link to the share page.
- The organizer turns notifications on per ก๊วน (off by default), so quiet nights spend nothing.
- The monthly free quota can never run out in a way that causes errors: the app stops sending before the quota is gone, shows the organizer how much is used, and treats any LINE failure as "not sent" without affecting the queue.

## Non-goals

- Other notifications (game ended, results, ทีมถัดไป #1 pre-alerts, session start).
- Players without a LINE account linked (added by name by the organizer): they keep using the share page.
- Paid OA plans, Web Push, SMS, LINE MINI App service messages.

## Anti-goals (failure even if it "works")

- A LINE outage, bad token or exhausted quota slows down, breaks or rolls back court assignment.
- Players or the organizer see an error because of notifications.
- The same player gets several messages for the same game.
- The quota is silently used up early in the month with nothing telling the organizer.

## Constraints and facts (researched 2026-12-08)

- LINE Notify ended 31 Mar 2025. The only route is a LINE Official Account (OA) with the Messaging API push endpoint (`POST https://api.line.me/v2/bot/message/push`).
- Thailand free OA plan: 300 messages/month, counted per recipient (one push to 4 players = 4). Push counts, reply does not. On the free plan, sends beyond the quota fail; nothing is charged. (Thai numbers come from a third-party pricing page dated Dec 2026; the organizer should confirm in LINE OA Manager.) Broadcasts the organizer sends by hand from OA Manager use the same quota.
- LINE exposes the real numbers: `GET /v2/bot/message/quota` and `GET /v2/bot/message/quota/consumption`.
- Push only reaches users who added the OA as a friend and haven't blocked it.
- The stored `players.line_user_id` comes from the existing LINE Login channel. It is valid for the OA only if the Messaging API channel is under the **same LINE provider** as the Login channel. If not, a new Login channel under the OA's provider is needed and players must log in again. Setup must check this first.
- The Login channel can be linked to the OA ("Linked OA"), and the authorize URL can take `bot_prompt=aggressive` to show an add-friend screen during login. The callback then gets `friendship_status_changed`, and `GET https://api.line.me/friendship/v1/status` (with the user's login access token) returns `friendFlag`.
- The app is request-driven on Vercel (no cron, no worker). All court placement goes through a few engine functions: `fillCourts` (via `claim_queue_team`, used by deal, auto-fill, refill after a game, start session) and `swapPlayer` (a new player swapped into a รอเริ่ม game). See `src/lib/engine.ts`.
- Estimated use: 3 courts × ~24 games × 4 players ≈ 96 messages per busy night, so 3 nights ≈ 290. It fits, but only just.

## Approaches considered

1. **Notify all 4 players when placed on a court, organizer switch per ก๊วน, quota guard** — chosen. Reaches the players who most need it (the ones not looking at the page); the switch keeps quiet nights free; the guard keeps the free plan safe.
2. Opt-in per player ("🔔 แจ้งเตือนฉัน"). Saves quota, but players who forget to opt in are exactly the ones who miss their turn.
3. Notify at ทีมถัดไป #1 instead. Same cost, but the waiting-team order changes often, so people would be told to get ready and then not play.

The user picked approach 1 and asked for a guard so the monthly quota running out never causes errors.

## Design

### When a message is sent

- After a successful placement on a court:
  - `fillCourts` after `claim_queue_team` returns a match: all 4 players.
  - `swapPlayer` on a รอเริ่ม game: only the player who came in.
- Only if the session's `line_notify` is on, and only to players with `line_user_id` set and `line_friend = true`.
- At most one message per (match, player). A dedupe record is written before sending, so a retry or a second refill never sends twice.
- Sending happens after the response is ready (Next's `after()` or equivalent in Next 16; the builder checks `node_modules/next/dist/docs/`), so court assignment latency doesn't change. Every error is caught and logged; nothing propagates to the engine or the user.

### Message

```
🏸 ถึงคิวคุณแล้ว! ไปคอร์ท 5
คู่กับ บี · เจอ ต้น + เอ
ดูคิว: https://<site>/s/<code>
```

When the game is รอเริ่ม and someone is still on another court, add a line such as "รอ ปอ เล่นจบก่อนเริ่ม". Text only (one message object per push, so it counts once per recipient).

### Quota guard (two layers, plus failure handling)

1. **Own counter:** a per-month counter in the DB. Before sending to N players, an atomic RPC reserves up to N slots against a limit (`LINE_MONTHLY_LIMIT`, default 290, leaving room below 300). It returns how many were granted; only that many are sent (players without enough slots are skipped). The month key uses Asia/Bangkok time.
2. **LINE's own numbers:** at most once every few minutes (cached in the counter row), read `quota` and `quota/consumption` from LINE. If LINE says the remaining quota is lower than the app's own count suggests (for example because the organizer broadcast from OA Manager), the app adopts LINE's number. If that read fails, fall back to the own counter.
3. **Failure handling:** if a push still fails because of the quota (LINE's "monthly limit" error), mark the month as exhausted so no more sends are tried until next month. Any other error (network, token, user blocked) is logged and that one message is counted as not sent. Nothing is retried in a loop.

### Friend status

- Link the OA to the Login channel and add `bot_prompt=aggressive` to the authorize URL in `src/app/api/auth/line/login/route.ts`.
- In the callback, after the player flow, read `friendFlag` from the friendship status API with the login access token and store it on every `players` row with that `line_user_id` (`line_friend`). Organizers who play also have player rows, so the same applies.
- A webhook route (`/api/line/webhook`, signature checked with the Messaging channel secret) handles `follow` / `unfollow` events and updates `line_friend`, so people who add or block the OA outside login stay correct.

### Organizer UI (session page)

- Next to "เริ่มเกมอัตโนมัติ": a toggle "แจ้งเตือน LINE" (off by default) with a line like "เดือนนี้ใช้ไป 120 / 290 ข้อความ · เพื่อน OA 9 จาก 14 คน".
- Only the super admin organizer (`organizers.role = 'super_admin'`) sees and can use the toggle (the server checks it too). Decided by the user: in practice there is one organizer, so one global monthly quota and counter is fine.
- The toggle turns itself off when the ก๊วน ends (`endSession` sets `line_notify = false`; reopening leaves it off). Decided by the user: quiet nights must not spend quota because someone forgot to switch it off. The UI hint says "เปิดเฉพาะรอบนี้ · ปิดเองเมื่อจบก๊วน".
- When the month is exhausted: "โควต้าเดือนนี้หมดแล้ว แจ้งเตือนหยุดถึงสิ้นเดือน". The toggle stays usable; nothing else changes.
- If the Messaging env vars are missing, the toggle is hidden (the feature is simply off).

### Player UI (share page)

- In the status card, a small line for players who are not friends yet: "เพิ่มเพื่อน LINE ก๊วน เพื่อรับแจ้งเตือนถึงคิว" with an add-friend link (OA basic ID / `https://line.me/R/ti/p/@...`, from an env var). Hidden when already a friend or when the session has notifications off.

### Data (one migration, run by hand on production before pushing)

- `sessions.line_notify boolean not null default false`
- `players.line_friend boolean not null default false`
- `line_push_month(month text primary key, sent int, line_used int, checked_at timestamptz, exhausted boolean)`
- `line_notified(match_id uuid, player_id uuid, primary key (match_id, player_id))`, cleaned with the match (FK on delete cascade)
- RPC `reserve_line_push(p_month text, p_n int, p_limit int) returns int` (row lock, returns granted count)

### Config (Vercel env)

- `LINE_MESSAGING_TOKEN` (long-lived channel access token), `LINE_MESSAGING_SECRET` (webhook signature), `LINE_OA_ID` (for the add-friend link), optional `LINE_MONTHLY_LIMIT` (default 290).

### Setup the organizer does by hand (written up as a checklist)

1. Use the existing LINE OA: the user confirmed it already has Messaging API on and is under the **same provider** as the existing LINE Login channel, so stored LINE user ids work as-is. (If that ever turns out wrong, stop: a provider change would break organizer and player login links and is a separate project.)
2. In the Login channel, link this OA.
3. Issue a long-lived channel access token; set the webhook URL to `https://<site>/api/line/webhook` and turn webhooks on; turn off auto-reply greetings if unwanted.
4. Add the env vars on Vercel, run the migration, deploy.
5. Players log in once more (or add the OA by QR) to become friends.

## Calls made while writing this (check them)

- Placement paths verified against the code by the reviewer: only `claim_queue_team` (from `fillCourts`) and `swapPlayer` put people on a court; `start_game` does not, so starting a รอเริ่ม game sends nothing new. `(match_id, player_id)` is a safe dedupe key because a swap keeps the same match row.
- When the quota can't cover all 4 players of a game, send to as many as were granted in team order and skip the rest (no partial retries later).
- Organizer logins also get `bot_prompt`, since the organizer plays too.

## Left to the builder

- Exact Next 16 API for running work after the response (`after()` or similar) — read the bundled docs.
- Message wording details and the exact LINE error codes for "monthly limit" vs "not a friend"; treat unknown 4xx as "not sent".
- How often to refresh LINE's quota numbers (a few minutes is fine).
- Tests: the quota reservation logic (pure part), message text, dedupe, "LINE down → engine unaffected", and the toggle off → nothing sent.
