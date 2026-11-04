-- Atomic court operations. Two phones ending games on different courts at the same moment used to
-- read the same queue and put the same 4 people on several courts. These run in one transaction,
-- lock the session row so writers on one session take turns, and re-check player status before claiming.

-- Put 4 players on a court. Returns the new match id, or null when the court is taken or any of the
-- 4 is no longer waiting (caller re-reads and retries).
create or replace function public.claim_match(p_session uuid, p_court int, p_team_a uuid[], p_team_b uuid[])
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

  insert into matches (session_id, court_no, status) values (p_session, p_court, 'playing') returning id into v_match;
  insert into match_players (match_id, player_id, team)
    select v_match, x, 'A' from unnest(p_team_a) x
    union all
    select v_match, x, 'B' from unnest(p_team_b) x;
  update session_players set status = 'playing' where session_id = p_session and player_id = any(v_ids);
  return v_match;
end;
$$;

-- End a live match. Finished: +1 game and back of the queue (stable order within the 4).
-- Cancelled: back to waiting, keep queue spot. Returns false if it was not live (double tap).
create or replace function public.finish_match(p_session uuid, p_match uuid, p_status text)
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
   where id = p_match and session_id = p_session and status = 'playing';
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

revoke execute on function public.claim_match(uuid, int, uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.finish_match(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_match(uuid, int, uuid[], uuid[]) to service_role;
grant execute on function public.finish_match(uuid, uuid, text) to service_role;
