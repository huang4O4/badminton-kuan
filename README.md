# ก๊วนแบด — badminton ก๊วน pair randomizer (v1)

Next.js 16 (App Router) + TypeScript + Tailwind · Supabase Postgres · LINE Login · Vercel.

## Roles
- **Super admin**: the LINE account whose user ID is `SUPER_ADMIN_LINE_ID`. Sees `/admin`.
- **Organizer**: LINE IDs on the allowlist (`organizers` table, managed from `/admin`).
- **Players**: open `/s/<share_code>` (read-only, no login, refreshes every 4 s).

Any other LINE account that logs in is rejected; only a row in `access_requests` (latest 20 kept) is written so the admin can approve it.

## Security model
- All DB access is server-side with the Supabase service role key (`src/lib/db.ts`, `server-only`).
- RLS is enabled on every table with **no policies**, and anon/authenticated grants are revoked, so the public anon/publishable key cannot read or write anything.
- Login: LINE OAuth 2.1 (state + nonce), ID token verified via LINE's `/oauth2/v2.1/verify`; we then issue our own HS256 JWT in an httpOnly cookie (`kuan_session`, 30 days). The organizer row is re-checked on every request, so suspend/delete is immediate.

## Pairing algorithm (`src/lib/pairing.ts`)
Levels BG=1, N=2, S=3, P=4. Next 4 = waiting players sorted by fewest games, then longest wait (resting skipped). Of the 3 possible splits, pick the smallest point difference; ties broken by fewer repeat partners, then fewer repeat opponents (from this session's history), then random. When a court taps “จบเกม”, those 4 go to the back of the queue and the court is refilled automatically.

Player status in a ก๊วน: พร้อม (`waiting`), on a court (`playing`), ไม่พร้อม (`resting`) and 🏠 กลับบ้าน (`left`). ไม่พร้อม shows ยังไม่มา until the player presses พร้อม after the ก๊วน was last started/reopened (`session_players.arrived`, migration `…0014`), then 😴 พัก. On the share page a player can go 🏠 ไม่ไหวเลี้ยว (left, out of the queue); only the organizer's กลับมา brings them back.

Concurrency: ending a game and claiming a court go through two Postgres functions, `finish_match` and `claim_match` (migration `…0003`). They lock the session row and re-check that the 4 players are still waiting, so two phones tapping “จบเกม” on different courts at once can't put the same person on two courts. Rest/rejoin/swap use conditional updates and answer 409 if the player's status changed under them.

## Setup
1. `cp .env.example .env.local` and fill in the blanks.
2. LINE Developers → LINE Login channel → **Callback URL**: `<NEXT_PUBLIC_SITE_URL>/api/auth/line/callback` (add both `http://localhost:3000/...` and the Vercel URL).
3. `pnpm install && pnpm dev`.
4. Database schema lives in `supabase/migrations/` (all 3 applied to project `dgqarmhsqvumasucjbsu`, Singapore).
5. Node 20 works (the server client passes `ws` to supabase-js because Node 20 has no global WebSocket); Node 22+ is preferred.
6. The service key may be the new `sb_secret_…` format or a legacy `service_role` JWT; supabase-js accepts both server-side.

## Deploy (Vercel)
`vercel.json` pins functions to `sin1` (Singapore), the same region as the database. Each request runs several queries in sequence, so keeping the functions next to the DB matters: from a far region each tap can take seconds.

Find your LINE user ID: LINE Developers console → your channel → Basic settings → “Your user ID”.

## Scripts
- `pnpm test` — vitest unit tests for the pairing algorithm
- `pnpm build` — production build
