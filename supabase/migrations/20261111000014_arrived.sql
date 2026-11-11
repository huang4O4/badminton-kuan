-- มาถึงแล้ว (arrived): has this player pressed พร้อม since the ก๊วน was last opened (started / reopened)?
-- ไม่พร้อม + not arrived = ยังไม่มา; ไม่พร้อม + arrived = 😴 พัก. The app clears it for the ก๊วน on start/reopen and
-- sets it whenever a player goes พร้อม (self, organizer, กลับมา) or is swapped onto a court. No SQL function sets a
-- player พร้อม from ไม่พร้อม (finish_game only turns playing -> waiting), so no function changes are needed.
alter table public.session_players add column if not exists arrived boolean not null default false;

-- one-time: players who are พร้อม / on a court right now have arrived.
update public.session_players set arrived = true where status in ('waiting', 'playing') and not arrived;
