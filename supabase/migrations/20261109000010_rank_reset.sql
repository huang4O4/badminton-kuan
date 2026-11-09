-- รีเซ็ตแรงค์ก๊วนนี้: the ranking of a session counts only games that ended after this time (null = never reset).
-- Game history is kept; older games are shown dimmed as "ก่อนรีเซ็ต · ไม่นับแรงค์".
alter table public.sessions add column if not exists rank_reset_at timestamptz;
