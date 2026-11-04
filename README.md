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

## Setup
1. `cp .env.example .env.local` and fill in the blanks.
2. LINE Developers → LINE Login channel → **Callback URL**: `<NEXT_PUBLIC_SITE_URL>/api/auth/line/callback` (add both `http://localhost:3000/...` and the Vercel URL).
3. `npm install && npm run dev`.
4. Database schema lives in `supabase/migrations/` (already applied to project `ynccaqoqpefimatycrdz`).

Find your LINE user ID: LINE Developers console → your channel → Basic settings → “Your user ID”.

## Scripts
- `npm test` — vitest unit tests for the pairing algorithm
- `npm run build` — production build
