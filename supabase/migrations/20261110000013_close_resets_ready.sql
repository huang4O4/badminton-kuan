-- ปิดก๊วน resets พร้อม: when a ก๊วน closes, every player still in it becomes ไม่พร้อม (status 'resting'); players who
-- left stay 'left'. The app's ปิดก๊วน (engine.endSession) does this in code; this migration makes the pg_cron
-- auto-close (auto_close_stale) do the same, so a reopened ก๊วน never fills courts from a stale พร้อม.
--  * auto_close_stale: same as 20261106000008, plus the reset after the session is marked ended.
--  * One-time clean-up: ก๊วน that are already ended get the same reset.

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
    update session_players set status = 'resting' where session_id = s.id and status <> 'left';
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.auto_close_stale(uuid) from public, anon, authenticated, service_role;

update public.session_players sp set status = 'resting'
  from public.sessions s
 where s.id = sp.session_id and s.status = 'ended' and sp.status <> 'left';
