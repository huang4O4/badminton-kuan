-- 🛠 ผู้ช่วย (helper): a LINE-linked member the organizer lets run the courts of THIS ก๊วน (start / cancel / end games,
-- pick winners, put teams on courts, swap players, arrange waiting teams) from /s/[code]/manage. Per ก๊วน, kept across
-- close / reopen; lost when the member is deleted or goes home (left). Checked by the app on every request.
alter table public.session_players add column if not exists helper boolean not null default false;
