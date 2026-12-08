-- Courts are stored by their REAL booked number ("คอร์ท 5"), not by slot position.
-- Before: matches.court_no / court_reservations.court_no held the slot 1..courts and sessions.court_numbers mapped
-- slot i -> court_numbers[i]. Editing the numbers during play (e.g. [3,4,5] -> [2,3,4,5]) moved every running game to
-- another real court. Now court_no IS the real number (1-999), so the organizer may add, close, reorder or renumber
-- courts freely; a court that has a game (playing or รอเริ่ม) cannot be removed (set_court_numbers refuses it).
--
-- Run ONCE, as a whole, in the Supabase SQL editor (it is one transaction; any error rolls everything back).
-- Run it right before deploying the app version that reads real numbers: the old app reads court_no as a slot.

begin;

-- 0. refuse a second run: the remap below is not idempotent (it would map real numbers again)
do $$
begin
  if to_regprocedure('public.set_court_numbers(uuid, integer[])') is not null then
    raise exception 'real_court_numbers already applied (set_court_numbers exists): nothing changed';
  end if;
end $$;

-- 1. every session gets an explicit list (null used to mean 1..courts)
update public.sessions
   set court_numbers = array(select generate_series(1, courts))
 where court_numbers is null;

-- 1b. stop (and change nothing) if two live games of one session would land on the same real court, which can only
-- happen when a session's list holds the same number twice ("03" and "3" used to slip through). Fix that session's
-- court_numbers by hand (or end one of the games), then run this file again.
do $$
declare v_bad text;
begin
  select string_agg(distinct session_id::text, ', ') into v_bad
    from (select m.session_id
            from public.matches m join public.sessions s on s.id = m.session_id
           where m.status = 'playing'
           group by m.session_id, coalesce(s.court_numbers[m.court_no], m.court_no)
          having count(*) > 1) x;
  if v_bad is not null then
    raise exception 'two live games would share a court in session(s): %', v_bad;
  end if;
end $$;

-- 2. relax the 1..10 checks (court_no is now a booked number 1-999)
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname
      from pg_constraint c
     where c.contype = 'c'
       and c.conrelid in ('public.matches'::regclass, 'public.court_reservations'::regclass)
       and pg_get_constraintdef(c.oid) like '%court_no%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

-- 3. slot -> real number, for every status (so history keeps its court labels).
-- A slot past the end of the list (a finished game on a court that was later removed) keeps its number, which is
-- exactly what it was shown as before. Two steps through +1000 so a swap such as [2,1] never hits the
-- one-live-match-per-court unique index halfway.
update public.matches m
   set court_no = 1000 + coalesce(s.court_numbers[m.court_no], m.court_no)
  from public.sessions s
 where s.id = m.session_id and m.court_no between 1 and 10;
update public.matches set court_no = court_no - 1000 where court_no > 1000;

update public.court_reservations r
   set court_no = 1000 + coalesce(s.court_numbers[r.court_no], r.court_no)
  from public.sessions s
 where s.id = r.session_id and r.court_no between 1 and 10;
update public.court_reservations set court_no = court_no - 1000 where court_no > 1000;

alter table public.matches add constraint matches_court_no_check check (court_no between 1 and 999);
alter table public.court_reservations add constraint court_reservations_court_no_check check (court_no between 1 and 999);

-- 4. claim_court: the court must be one of the session's numbers (latest body from 20261110000012, plus that check)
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
  -- a court removed meanwhile (set_court_numbers holds the same lock) -> null, the caller re-reads
  perform 1 from sessions where id = p_session and status = 'live'
     and p_court = any(coalesce(court_numbers, array(select generate_series(1, courts))))
     for update;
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

-- 5. old per-court reservations (unused by the app since the shared queue): same court check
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
  perform 1 from sessions where id = p_session and status <> 'ended'
     and p_court = any(coalesce(court_numbers, array(select generate_series(1, courts))))
     for update;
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

-- 6. Change the booked court list (add / close / reorder / renumber). Locks the session like claim_court, so a
-- court cannot get a game while it is being removed. Returns the courts that still have a game (playing or รอเริ่ม)
-- but are missing from p_numbers; when that is empty the list was saved, otherwise nothing changed.
-- Per-court reservations on a removed court are dropped (the app no longer creates them).
-- The app validates p_numbers (1-10 unique numbers 1-999) before calling.
create or replace function public.set_court_numbers(p_session uuid, p_numbers int[])
returns int[]
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_blocked int[];
begin
  if coalesce(array_length(p_numbers, 1), 0) not between 1 and 10
     or (select count(distinct x) from unnest(p_numbers) x) <> array_length(p_numbers, 1)
     or exists (select 1 from unnest(p_numbers) x where x is null or x not between 1 and 999) then
    raise exception 'BAD_COURTS';
  end if;
  perform 1 from sessions where id = p_session for update;
  if not found then raise exception 'NO_SESSION'; end if;
  select coalesce(array_agg(distinct court_no order by court_no), array[]::int[]) into v_blocked
    from matches where session_id = p_session and status = 'playing' and not (court_no = any(p_numbers));
  if cardinality(v_blocked) > 0 then return v_blocked; end if;
  delete from court_reservations where session_id = p_session and not (court_no = any(p_numbers));
  update sessions set courts = array_length(p_numbers, 1), court_numbers = p_numbers where id = p_session;
  return v_blocked;
end;
$$;

revoke execute on function public.claim_court(uuid, int, uuid[], uuid[], boolean) from public, anon, authenticated;
revoke execute on function public.set_reservation(uuid, int, uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.set_court_numbers(uuid, int[]) from public, anon, authenticated;
grant execute on function public.claim_court(uuid, int, uuid[], uuid[], boolean) to service_role;
grant execute on function public.set_reservation(uuid, int, uuid[], uuid[]) to service_role;
grant execute on function public.set_court_numbers(uuid, int[]) to service_role;

commit;
