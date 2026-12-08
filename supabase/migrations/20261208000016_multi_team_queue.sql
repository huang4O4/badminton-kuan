-- Multi-team queue: one player may sit in several waiting teams at once (organizers plan rounds ahead).
-- Claiming a team takes only that team off the queue; the same players stay in their other waiting teams.
--  * queue_team_players: primary key becomes (team_id, player_id) (was (session_id, player_id)).
--    The FK to session_players (on delete cascade) is unchanged.
--  * can_queue: a player can be put in a waiting team while still in the session (waiting or playing).
--  * set_queue_team: uses can_queue and no longer refuses players who are in another waiting team.
--  * claim_queue_team: locks the session, re-checks that p_team still exists and that all its members are in the
--    split and still waiting, then claims.
--    It no longer removes the 4 players from other waiting teams.
-- No rollback: once a player sits in two teams, the old (session_id, player_id) primary key cannot be re-added.

alter table public.queue_team_players drop constraint if exists queue_team_players_pkey;
alter table public.queue_team_players add primary key (team_id, player_id);
create index if not exists queue_team_players_sp_idx on public.queue_team_players(session_id, player_id);
-- Redundant: the new primary key starts with team_id.
drop index if exists public.queue_team_players_team_idx;

-- Player p may be put in a waiting team (still in the session: waiting or playing).
create or replace function public.can_queue(p_session uuid, p_player uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (select 1 from session_players
                  where session_id = p_session and player_id = p_player and status in ('waiting','playing'));
$$;

-- Create (p_team null) or replace a waiting team. Returns the team id, or null when a player is no longer
-- available (caller re-reads). Adds new teams at the back of the queue. Players may be in other waiting teams.
create or replace function public.set_queue_team(p_session uuid, p_team uuid, p_team_a uuid[], p_team_b uuid[])
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_ids uuid[] := p_team_a || p_team_b;
  v_team uuid := p_team;
begin
  if array_length(p_team_a, 1) is distinct from 2 or array_length(p_team_b, 1) is distinct from 2
     or (select count(distinct x) from unnest(v_ids) x) <> 4 then
    raise exception 'BAD_TEAMS';
  end if;
  perform 1 from sessions where id = p_session and status <> 'ended' for update;
  if not found then return null; end if;
  if (select count(*) from unnest(v_ids) x where can_queue(p_session, x)) <> 4 then return null; end if;
  if v_team is null then
    insert into queue_teams (session_id, position)
      values (p_session, (select coalesce(max(position), 0) + 1 from queue_teams where session_id = p_session))
      returning id into v_team;
  else
    perform 1 from queue_teams where id = v_team and session_id = p_session;
    if not found then return null; end if;
    delete from queue_team_players where team_id = v_team;
  end if;
  insert into queue_team_players (team_id, session_id, player_id, team)
    select v_team, p_session, x, 'A' from unnest(p_team_a) x
    union all
    select v_team, p_session, x, 'B' from unnest(p_team_b) x;
  return v_team;
end;
$$;

-- Put a team on a court (รอเริ่ม unless p_started) and take only that team out of the queue.
-- p_team may be null (auto pick). Returns null (caller re-reads) when p_team is gone, when a current member of
-- p_team is not in p_team_a || p_team_b, or when a member is no longer waiting.
-- The 4 players stay in any other waiting team; teams left empty are deleted.
create or replace function public.claim_queue_team(p_session uuid, p_court int, p_team uuid, p_team_a uuid[], p_team_b uuid[], p_started boolean)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_match uuid;
begin
  -- Serialize with other claims in this session (claim_court re-locks the same row: no-op).
  perform 1 from sessions where id = p_session for update;
  -- After the lock, when p_team is given: the team must still exist (an overlapping run may have claimed it),
  -- and every current member must be in p_team_a || p_team_b and still waiting. So two overlapping runs cannot
  -- both claim teams that share a player, and no member's planned place is dropped silently.
  if p_team is not null then
    perform 1 from queue_teams where id = p_team and session_id = p_session;
    if not found then return null; end if;
    if exists (
         select 1 from queue_team_players p
           left join session_players sp on sp.session_id = p.session_id and sp.player_id = p.player_id
          where p.team_id = p_team
            and (sp.status is distinct from 'waiting'
                 or not coalesce(p.player_id = any(p_team_a || p_team_b), false))) then
      return null;
    end if;
  end if;
  v_match := claim_court(p_session, p_court, p_team_a, p_team_b, p_started);
  if v_match is null then return null; end if;
  delete from queue_teams t where t.session_id = p_session
     and (t.id = p_team or not exists (select 1 from queue_team_players p where p.team_id = t.id));
  return v_match;
end;
$$;

revoke execute on function public.can_queue(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.set_queue_team(uuid, uuid, uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.claim_queue_team(uuid, int, uuid, uuid[], uuid[], boolean) from public, anon, authenticated;
grant execute on function public.can_queue(uuid, uuid) to service_role;
grant execute on function public.set_queue_team(uuid, uuid, uuid[], uuid[]) to service_role;
grant execute on function public.claim_queue_team(uuid, int, uuid, uuid[], uuid[], boolean) to service_role;
