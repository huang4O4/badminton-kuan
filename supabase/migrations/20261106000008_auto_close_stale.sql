-- Stop games from staying 'playing' forever when nobody presses จบเกม. Additive only.
--  * matches.auto_closed: true when the system (not a person) ended the match. Such matches never have a winner,
--    so they never count toward the ranking.
--  * auto_close_stale(p_session): idempotent clean-up, safe to call often and concurrently.
--    A live session whose end (play_date + end_time, Asia/Bangkok; no end_time = end of that day) is more than
--    1 hour ago is closed like ปิดก๊วน: started games end with no winner, รอเริ่ม games are cancelled,
--    waiting teams are cleared, status -> 'ended'. p_session null = every session. Sessions locked by someone else are skipped (FOR UPDATE SKIP LOCKED) and
--    picked up on the next call. Returns the number of matches + sessions it closed.
--  * Run only by pg_cron every 10 minutes (the app never calls it), so no API role may execute it.

alter table public.matches add column if not exists auto_closed boolean not null default false;

create or replace function public.auto_close_stale(p_session uuid default null)
returns int
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_grace interval := interval '1 hour';
  v_n int := 0;
  s record;
  m record;
begin
  for s in
    select id from sessions
     where status = 'live' and (p_session is null or id = p_session)
       and ((play_date + coalesce(end_time, time '23:59:59')) at time zone 'Asia/Bangkok') + v_grace < v_now
       for update skip locked
  loop
    for m in
      select id, started from matches
       where session_id = s.id and status = 'playing'
    loop
      if finish_game(s.id, m.id, case when m.started then 'finished' else 'cancelled' end) then
        update matches set auto_closed = true, winner_team = null where id = m.id;
        v_n := v_n + 1;
      end if;
    end loop;
    delete from queue_teams where session_id = s.id;
    update sessions set status = 'ended' where id = s.id and status = 'live';
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.auto_close_stale(uuid) from public, anon, authenticated, service_role;

-- Safety net every 10 minutes (pg_cron is available on the Supabase free tier).
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'badminton-auto-close-stale';
select cron.schedule('badminton-auto-close-stale', '*/10 * * * *', $$select public.auto_close_stale(null)$$);
