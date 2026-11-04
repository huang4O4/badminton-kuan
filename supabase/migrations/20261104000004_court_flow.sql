-- Court flow v2 (additive only: new columns, a new table and new functions; nothing is dropped).
--  * matches.started = false means the 4 are on court but the organizer has not pressed ▶ เริ่มเกม (รอเริ่ม).
--    Existing live matches are already being played, so the default is true.
--  * sessions.auto_start: when the next team enters a court it starts right away (no รอเริ่ม step).
--  * court_reservations: a waiting team ("ทีมรอ") the organizer arranged for one specific court.
--    Reserved players stay 'waiting' in session_players but are never auto-picked for another court.

alter table public.sessions add column if not exists auto_start boolean not null default false;
alter table public.matches add column if not exists started boolean not null default true;

create table if not exists public.court_reservations (
  session_id uuid not null,
  court_no int not null check (court_no between 1 and 10),
  player_id uuid not null,
  team text not null check (team in ('A','B')),
  created_at timestamptz not null default now(),
  primary key (session_id, player_id),
  foreign key (session_id, player_id) references public.session_players(session_id, player_id) on delete cascade
);
create index if not exists court_reservations_court_idx on public.court_reservations(session_id, court_no);
alter table public.court_reservations enable row level security;
revoke all on public.court_reservations from anon, authenticated;

create trigger court_reservations_touch after insert or update or delete on public.court_reservations
  for each row execute function public.touch_session();

-- Replace the waiting team of one court. All 4 must be waiting and not reserved for another court.
create or replace function public.set_reservation(p_session uuid, p_court int, p_team_a uuid[], p_team_b uuid[])
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_ids uuid[] := p_team_a || p_team_b;
  v_ok int;
begin
  if array_length(p_team_a, 1) is distinct from 2 or array_length(p_team_b, 1) is distinct from 2
     or (select count(distinct x) from unnest(v_ids) x) <> 4 then
    raise exception 'BAD_TEAMS';
  end if;
  perform 1 from sessions where id = p_session and status <> 'ended' and p_court between 1 and courts for update;
  if not found then return false; end if;
  select count(*) into v_ok from session_players
   where session_id = p_session and player_id = any(v_ids) and status = 'waiting';
  if v_ok <> 4 then return false; end if;
  if exists (select 1 from court_reservations
              where session_id = p_session and player_id = any(v_ids) and court_no <> p_court) then
    return false;
  end if;
  delete from court_reservations where session_id = p_session and court_no = p_court;
  insert into court_reservations (session_id, court_no, player_id, team)
    select p_session, p_court, x, 'A' from unnest(p_team_a) x
    union all
    select p_session, p_court, x, 'B' from unnest(p_team_b) x;
  return true;
end;
$$;

-- Put 4 players on a court, either waiting for ▶ (p_started = false) or already playing.
-- Returns null when the court is taken, any of the 4 stopped waiting, or one of them is reserved for
-- a different court (caller re-reads and retries). Their reservation rows are consumed.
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
  select count(*) into v_ok from session_players
   where session_id = p_session and player_id = any(v_ids) and status = 'waiting';
  if v_ok <> 4 then return null; end if;
  if exists (select 1 from court_reservations
              where session_id = p_session and player_id = any(v_ids) and court_no <> p_court) then
    return null;
  end if;

  insert into matches (session_id, court_no, status, started, started_at)
    values (p_session, p_court, 'playing', p_started, clock_timestamp()) returning id into v_match;
  insert into match_players (match_id, player_id, team)
    select v_match, x, 'A' from unnest(p_team_a) x
    union all
    select v_match, x, 'B' from unnest(p_team_b) x;
  update session_players set status = 'playing' where session_id = p_session and player_id = any(v_ids);
  delete from court_reservations where session_id = p_session and player_id = any(v_ids);
  return v_match;
end;
$$;

-- End a match. 'finished' only applies to a started game (+1 game, back of the queue);
-- 'cancelled' sends the 4 back to waiting and keeps their queue spot.
-- Conditional update => returns false on a double tap / already ended, so it is idempotent.
create or replace function public.finish_game(p_session uuid, p_match uuid, p_status text)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  if p_status not in ('finished', 'cancelled') then raise exception 'BAD_STATUS'; end if;
  perform 1 from sessions where id = p_session for update;
  update matches set status = p_status, ended_at = v_now
   where id = p_match and session_id = p_session and status = 'playing'
     and (p_status = 'cancelled' or started);
  if not found then return false; end if;

  with mp as (
    select player_id, row_number() over (order by player_id) as rn
      from match_players where match_id = p_match
  )
  update session_players sp
     set status = case when sp.status = 'playing' then 'waiting' else sp.status end,
         games_played = sp.games_played + case when p_status = 'finished' then 1 else 0 end,
         queued_at = case when p_status = 'finished' then v_now + (mp.rn * interval '1 millisecond') else sp.queued_at end
    from mp
   where sp.session_id = p_session and sp.player_id = mp.player_id;
  return true;
end;
$$;

revoke execute on function public.set_reservation(uuid, int, uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.claim_court(uuid, int, uuid[], uuid[], boolean) from public, anon, authenticated;
revoke execute on function public.finish_game(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.set_reservation(uuid, int, uuid[], uuid[]) to service_role;
grant execute on function public.claim_court(uuid, int, uuid[], uuid[], boolean) to service_role;
grant execute on function public.finish_game(uuid, uuid, text) to service_role;
