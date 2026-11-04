-- Limits, housekeeping and admin helper functions

-- max 200 saved players per organizer
create or replace function public.enforce_player_limit()
returns trigger language plpgsql set search_path = public as $$
begin
  if (select count(*) from public.players where organizer_id = new.organizer_id) >= 200 then
    raise exception 'PLAYER_LIMIT: max 200 players per organizer' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger players_limit before insert on public.players
  for each row execute function public.enforce_player_limit();

-- keep only the latest 20 access requests
create or replace function public.trim_access_requests()
returns trigger language plpgsql set search_path = public as $$
begin
  delete from public.access_requests
  where id in (select id from public.access_requests order by requested_at desc offset 20);
  return null;
end $$;
create trigger access_requests_trim after insert or update on public.access_requests
  for each statement execute function public.trim_access_requests();

-- touch sessions.updated_at whenever anything inside the session changes
create or replace function public.touch_session()
returns trigger language plpgsql set search_path = public as $$
declare sid uuid;
begin
  sid := coalesce(new.session_id, old.session_id);
  update public.sessions set updated_at = now() where id = sid;
  return null;
end $$;
create trigger session_players_touch after insert or update or delete on public.session_players
  for each row execute function public.touch_session();
create trigger matches_touch after insert or update or delete on public.matches
  for each row execute function public.touch_session();

-- delete match history (and old audit logs) older than 6 months
create or replace function public.cleanup_old_history()
returns jsonb language plpgsql set search_path = public as $$
declare m int; a int;
begin
  delete from public.matches where coalesce(ended_at, started_at) < now() - interval '6 months';
  get diagnostics m = row_count;
  delete from public.audit_logs where created_at < now() - interval '6 months';
  get diagnostics a = row_count;
  return jsonb_build_object('matches_deleted', m, 'audit_logs_deleted', a);
end $$;

-- database size for the admin dashboard
create or replace function public.db_size_bytes()
returns bigint language sql stable set search_path = public as $$
  select pg_database_size(current_database());
$$;

-- only the service role (server) may call these
revoke execute on function public.cleanup_old_history() from public, anon, authenticated;
revoke execute on function public.db_size_bytes() from public, anon, authenticated;
revoke execute on function public.enforce_player_limit() from public, anon, authenticated;
revoke execute on function public.trim_access_requests() from public, anon, authenticated;
revoke execute on function public.touch_session() from public, anon, authenticated;
grant execute on function public.cleanup_old_history() to service_role;
grant execute on function public.db_size_bytes() to service_role;

-- schedule daily cleanup at 03:00 Asia/Bangkok (20:00 UTC)
create extension if not exists pg_cron;
select cron.schedule('cleanup-old-history', '0 20 * * *', $$select public.cleanup_old_history()$$);
