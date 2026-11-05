-- Waiting teams ("ทีมรอ") may include players who are still in a started game on another court.
-- Additive only: functions are replaced / added; no table, column or data is dropped.
--  * set_reservation: a player may be 'waiting', or in a started game and not already in a รอเริ่ม match.
--  * claim_court: such a reserved player can go on their reserved court as รอเริ่ม while still playing
--    elsewhere. A match with a busy player never auto-starts.
--  * start_game: ▶ is refused while any of the 4 is still in a started game elsewhere.
--  * finish_game: a player who is also in another live match stays 'playing' (already assigned there)
--    instead of going back to the queue.
-- So a player is in at most one started match plus at most one not-started match.

-- Player p can be lined up for another court right now (caller holds the session lock).
create or replace function public.can_line_up(p_session uuid, p_player uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (select 1 from session_players sp where sp.session_id = p_session and sp.player_id = p_player and sp.status = 'waiting')
      or (    exists (select 1 from matches m join match_players mp on mp.match_id = m.id
                       where m.session_id = p_session and m.status = 'playing' and m.started and mp.player_id = p_player)
          and not exists (select 1 from matches m join match_players mp on mp.match_id = m.id
                           where m.session_id = p_session and m.status = 'playing' and not m.started and mp.player_id = p_player));
$$;

create or replace function public.set_reservation(p_session uuid, p_court int, p_team_a uuid[], p_team_b uuid[])
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_ids uuid[] := p_team_a || p_team_b;
begin
  if array_length(p_team_a, 1) is distinct from 2 or array_length(p_team_b, 1) is distinct from 2
     or (select count(distinct x) from unnest(v_ids) x) <> 4 then
    raise exception 'BAD_TEAMS';
  end if;
  perform 1 from sessions where id = p_session and status <> 'ended' and p_court between 1 and courts for update;
  if not found then return false; end if;
  if (select count(*) from unnest(v_ids) x where public.can_line_up(p_session, x)) <> 4 then return false; end if;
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

-- Put 4 players on a court as รอเริ่ม (p_started = false) or playing. Each must be waiting, or be reserved
-- for this court and still in a started game elsewhere (then the match is forced to รอเริ่ม).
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
  v_waiting int;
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
  if exists (select 1 from court_reservations
              where session_id = p_session and player_id = any(v_ids) and court_no <> p_court) then
    return null;
  end if;
  select count(*) into v_waiting from session_players
   where session_id = p_session and player_id = any(v_ids) and status = 'waiting';
  select count(*) into v_busy from session_players sp
   where sp.session_id = p_session and sp.player_id = any(v_ids) and sp.status = 'playing'
     and exists (select 1 from court_reservations r where r.session_id = p_session and r.court_no = p_court and r.player_id = sp.player_id)
     and public.can_line_up(p_session, sp.player_id);
  if v_waiting + v_busy <> 4 then return null; end if;

  insert into matches (session_id, court_no, status, started, started_at)
    values (p_session, p_court, 'playing', p_started and v_busy = 0, clock_timestamp()) returning id into v_match;
  insert into match_players (match_id, player_id, team)
    select v_match, x, 'A' from unnest(p_team_a) x
    union all
    select v_match, x, 'B' from unnest(p_team_b) x;
  update session_players set status = 'playing' where session_id = p_session and player_id = any(v_ids);
  delete from court_reservations where session_id = p_session and player_id = any(v_ids);
  return v_match;
end;
$$;

-- ▶ เริ่มเกม. 'ok', 'busy' (someone is still in a started game elsewhere) or 'gone' (already started / ended).
create or replace function public.start_game(p_session uuid, p_match uuid)
returns text
language plpgsql
security invoker
set search_path = public
as $$
begin
  perform 1 from sessions where id = p_session for update;
  if not exists (select 1 from matches where id = p_match and session_id = p_session and status = 'playing' and not started) then
    return 'gone';
  end if;
  if exists (select 1 from match_players me
               join match_players other on other.player_id = me.player_id and other.match_id <> me.match_id
               join matches m on m.id = other.match_id and m.status = 'playing' and m.started
              where me.match_id = p_match) then
    return 'busy';
  end if;
  update matches set started = true, started_at = clock_timestamp() where id = p_match;
  return 'ok';
end;
$$;

-- End a match. 'finished' only applies to a started game (+1 game, back of the queue);
-- 'cancelled' sends the 4 back keeping their queue spot. Anyone also in another live match stays 'playing'.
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
     set status = case
                    when sp.status <> 'playing' then sp.status
                    when exists (select 1 from matches m join match_players o on o.match_id = m.id
                                  where m.session_id = p_session and m.status = 'playing' and o.player_id = sp.player_id) then 'playing'
                    else 'waiting'
                  end,
         games_played = sp.games_played + case when p_status = 'finished' then 1 else 0 end,
         queued_at = case when p_status = 'finished' then v_now + (mp.rn * interval '1 millisecond') else sp.queued_at end
    from mp
   where sp.session_id = p_session and sp.player_id = mp.player_id;
  return true;
end;
$$;

revoke execute on function public.can_line_up(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.set_reservation(uuid, int, uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.claim_court(uuid, int, uuid[], uuid[], boolean) from public, anon, authenticated;
revoke execute on function public.start_game(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.finish_game(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.can_line_up(uuid, uuid) to service_role;
grant execute on function public.set_reservation(uuid, int, uuid[], uuid[]) to service_role;
grant execute on function public.claim_court(uuid, int, uuid[], uuid[], boolean) to service_role;
grant execute on function public.start_game(uuid, uuid) to service_role;
grant execute on function public.finish_game(uuid, uuid, text) to service_role;
