-- V7 ระดับมือ per ก๊วน + next team from everyone.
--  * sessions.levels: the ก๊วน's level names, weakest -> strongest (pairing points = place 1..n). Set when the ก๊วน
--    is created, never edited. Existing ก๊วน get the 4 defaults.
--  * Levels are stored by name and are per ก๊วน: the old BG/N/S/P check constraints go and the column becomes nullable.
--    ALL existing levels are wiped (null = ยังไม่มีระดับ; such players are never auto-paired until the organizer sets one).
--  * players.level + players.level_session_id: the level a LINE player picked when registering on that ก๊วน's share
--    page; applied when the organizer adds them to that ก๊วน.
--  * claim_court: a player still in a started game on another court (not already on a รอเริ่ม court) may be put on a
--    free court as รอเริ่ม (▶ stays locked until they finish), so the next team can mix players from all courts.
--    (Before, this only worked through the old court_reservations table, which the app no longer uses.)

alter table public.sessions add column if not exists levels text[];
update public.sessions set levels = array['ลูกเจี๊ยบ','ไก่โอ๊ค','ไก่แจ้','ไก่ชน'] where levels is null;
alter table public.sessions alter column levels set default array['ลูกเจี๊ยบ','ไก่โอ๊ค','ไก่แจ้','ไก่ชน'];
alter table public.sessions alter column levels set not null;
alter table public.sessions drop constraint if exists sessions_levels_check;
alter table public.sessions add constraint sessions_levels_check check (cardinality(levels) between 1 and 6);

alter table public.players drop constraint if exists players_level_check;
alter table public.players alter column level drop not null;
alter table public.session_players drop constraint if exists session_players_level_check;
alter table public.session_players alter column level drop not null;

alter table public.players add column if not exists level_session_id uuid references public.sessions(id) on delete set null;

update public.players set level = null, level_session_id = null;
update public.session_players set level = null;

-- Put 4 players on a court as รอเริ่ม (p_started = false) or playing. Each must be waiting, or still in a started game
-- elsewhere and not already on a รอเริ่ม court (then the match is forced to รอเริ่ม).
-- Returns null when the court is taken or the 4 are no longer eligible (caller re-reads and retries).
create or replace function public.claim_court(p_session uuid, p_court int, p_team_a uuid[], p_team_b uuid[], p_started boolean)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_ids uuid[] := p_team_a || p_team_b;
  v_match uuid;
  v_ok int;
  v_busy int;
begin
  if array_length(p_team_a, 1) is distinct from 2 or array_length(p_team_b, 1) is distinct from 2
     or (select count(distinct x) from unnest(v_ids) x) <> 4 then
    raise exception 'BAD_TEAMS';
  end if;
  perform 1 from sessions where id = p_session and status = 'live' for update;
  if not found then return null; end if;
  if exists (select 1 from matches where session_id = p_session and court_no = p_court and status = 'playing') then
    return null;
  end if;
  select count(*) into v_ok from unnest(v_ids) x where public.can_line_up(p_session, x);
  if v_ok <> 4 then return null; end if;
  select count(*) into v_busy from session_players
   where session_id = p_session and player_id = any(v_ids) and status = 'playing';

  insert into matches (session_id, court_no, status, started, started_at)
    values (p_session, p_court, 'playing', p_started and v_busy = 0, clock_timestamp()) returning id into v_match;
  insert into match_players (match_id, player_id, team)
    select v_match, x, 'A' from unnest(p_team_a) x
    union all
    select v_match, x, 'B' from unnest(p_team_b) x;
  update session_players set status = 'playing' where session_id = p_session and player_id = any(v_ids);
  return v_match;
end;
$$;

revoke execute on function public.claim_court(uuid, int, uuid[], uuid[], boolean) from public, anon, authenticated;
grant execute on function public.claim_court(uuid, int, uuid[], uuid[], boolean) to service_role;
