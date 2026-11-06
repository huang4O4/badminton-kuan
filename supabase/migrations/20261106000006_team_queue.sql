-- V3: one shared, ordered queue of waiting teams ("ทีมถัดไป #1, #2 ...") that is not tied to a court.
-- Additive only: court_reservations is kept (no longer used by the app); its rows are moved into the new queue.
--  * queue_teams: one waiting team, ordered by position (smaller = earlier).
--  * queue_team_players: its members; a player is in at most one waiting team per session (primary key).
--    Rows cascade away when the player is removed from the session.
--  * set_queue_team: create or replace a waiting team atomically (all 4 must be lined up-able, not in another team).
--  * claim_queue_team: put a team on a free court (via claim_court) and remove it from the queue in one transaction.

create table if not exists public.queue_teams (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  position int not null,
  created_at timestamptz not null default now()
);
create index if not exists queue_teams_session_idx on public.queue_teams(session_id, position);

create table if not exists public.queue_team_players (
  team_id uuid not null references public.queue_teams(id) on delete cascade,
  session_id uuid not null,
  player_id uuid not null,
  team text not null check (team in ('A','B')),
  primary key (session_id, player_id),
  foreign key (session_id, player_id) references public.session_players(session_id, player_id) on delete cascade
);
create index if not exists queue_team_players_team_idx on public.queue_team_players(team_id);

alter table public.queue_teams enable row level security;
alter table public.queue_team_players enable row level security;
revoke all on public.queue_teams from anon, authenticated;
revoke all on public.queue_team_players from anon, authenticated;

drop trigger if exists queue_teams_touch on public.queue_teams;
create trigger queue_teams_touch after insert or update or delete on public.queue_teams
  for each row execute function public.touch_session();
drop trigger if exists queue_team_players_touch on public.queue_team_players;
create trigger queue_team_players_touch after insert or update or delete on public.queue_team_players
  for each row execute function public.touch_session();

-- Move existing per-court waiting teams into the shared queue (court order), then clear them.
do $$
declare r record; v_team uuid; v_pos int;
begin
  for r in select session_id, court_no from public.court_reservations group by session_id, court_no order by session_id, court_no loop
    select coalesce(max(position), 0) + 1 into v_pos from public.queue_teams where session_id = r.session_id;
    insert into public.queue_teams (session_id, position) values (r.session_id, v_pos) returning id into v_team;
    insert into public.queue_team_players (team_id, session_id, player_id, team)
      select v_team, session_id, player_id, team from public.court_reservations
       where session_id = r.session_id and court_no = r.court_no
      on conflict do nothing;
  end loop;
  delete from public.court_reservations;
end $$;

-- Create (p_team null) or replace a waiting team. Returns the team id, or null when a player is no longer
-- available (caller re-reads). Adds new teams at the back of the queue.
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
  if (select count(*) from unnest(v_ids) x where can_line_up(p_session, x)) <> 4 then return null; end if;
  if exists (select 1 from queue_team_players
              where session_id = p_session and player_id = any(v_ids) and team_id is distinct from p_team) then
    return null;
  end if;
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

-- Put a team on a court (รอเริ่ม unless p_started) and take it out of the queue. p_team may be null (auto pick).
-- Any of the 4 who sat in another waiting team leave it; teams left empty are deleted.
create or replace function public.claim_queue_team(p_session uuid, p_court int, p_team uuid, p_team_a uuid[], p_team_b uuid[], p_started boolean)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_match uuid;
begin
  v_match := claim_court(p_session, p_court, p_team_a, p_team_b, p_started);
  if v_match is null then return null; end if;
  delete from queue_team_players where session_id = p_session and player_id = any(p_team_a || p_team_b);
  delete from queue_teams t where t.session_id = p_session
     and (t.id = p_team or not exists (select 1 from queue_team_players p where p.team_id = t.id));
  return v_match;
end;
$$;

revoke execute on function public.set_queue_team(uuid, uuid, uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.claim_queue_team(uuid, int, uuid, uuid[], uuid[], boolean) from public, anon, authenticated;
grant execute on function public.set_queue_team(uuid, uuid, uuid[], uuid[]) to service_role;
grant execute on function public.claim_queue_team(uuid, int, uuid, uuid[], uuid[], boolean) to service_role;
