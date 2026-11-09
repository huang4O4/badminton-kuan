-- V5 player accounts: an ordinary player logs in with LINE on the share page and registers in that
-- organizer's roster (players). One LINE account can be in many organizers' rosters, at most once each.
-- display name and picture come from LINE and are refreshed on every login (no image files stored).
-- Player logins never touch organizers / access_requests.
alter table public.players add column if not exists line_user_id text;
alter table public.players add column if not exists line_name text;
alter table public.players add column if not exists picture_url text;

create unique index if not exists players_organizer_line_uidx on public.players(organizer_id, line_user_id) where line_user_id is not null;
create index if not exists players_line_idx on public.players(line_user_id) where line_user_id is not null;
