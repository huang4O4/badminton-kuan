-- LINE turn notifications: per-session switch, per-player friend flag, monthly push quota counter, de-dup table.
--
-- Run ONCE in the Supabase SQL editor before deploying the app version that reads sessions.line_notify.
-- (Idempotent where possible; one transaction, any error rolls everything back.)

begin;

alter table public.sessions add column if not exists line_notify boolean not null default false;
alter table public.players  add column if not exists line_friend boolean not null default false;
-- players_line_idx on players(line_user_id) already exists (20261109000011)

create table if not exists public.line_push_month (
  month text primary key check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  sent int not null default 0 check (sent >= 0),
  line_used int,
  checked_at timestamptz,
  exhausted boolean not null default false
);
create table if not exists public.line_notified (
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (match_id, player_id)
);
alter table public.line_push_month enable row level security;
alter table public.line_notified enable row level security;
revoke all on public.line_push_month, public.line_notified from anon, authenticated;

-- ending a ก๊วน (endSession or pg_cron auto_close_stale) always switches notifications off
create or replace function public.line_notify_off_on_end() returns trigger
language plpgsql set search_path = public as $$
begin new.line_notify := false; return new; end $$;
drop trigger if exists sessions_line_notify_off on public.sessions;
create trigger sessions_line_notify_off before update of status on public.sessions
  for each row when (new.status = 'ended') execute function public.line_notify_off_on_end();

create or replace function public.reserve_line_push(p_month text, p_n int, p_limit int)
returns int language plpgsql security invoker set search_path = public as $$
declare v_sent int; v_ex boolean; v_grant int;
begin
  if p_n is null or p_n <= 0 or p_limit is null or p_limit <= 0 then return 0; end if;
  insert into line_push_month (month) values (p_month) on conflict (month) do nothing;
  select sent, exhausted into v_sent, v_ex from line_push_month where month = p_month for update;
  if v_ex then return 0; end if;
  v_grant := least(p_n, greatest(p_limit - v_sent, 0));
  if v_grant > 0 then update line_push_month set sent = sent + v_grant where month = p_month; end if;
  return v_grant;
end $$;

-- LINE's own numbers: own count only ever rises to them. p_floor null = unlimited plan or LINE read failed (no raise);
-- p_line_used null = LINE read failed (keep the old value). checked_at is always stamped, so a LINE outage is not re-fetched on every placement.
create or replace function public.sync_line_usage(p_month text, p_floor int, p_line_used int)
returns void language plpgsql security invoker set search_path = public as $$
begin
  insert into line_push_month (month) values (p_month) on conflict (month) do nothing;
  update line_push_month
     set sent = greatest(sent, coalesce(p_floor, 0)), line_used = coalesce(p_line_used, line_used), checked_at = now()
   where month = p_month;
end $$;

revoke execute on function public.line_notify_off_on_end() from public, anon, authenticated;
revoke execute on function public.reserve_line_push(text, int, int) from public, anon, authenticated;
revoke execute on function public.sync_line_usage(text, int, int) from public, anon, authenticated;
grant execute on function public.reserve_line_push(text, int, int) to service_role;
grant execute on function public.sync_line_usage(text, int, int) to service_role;

commit;

-- Check after running:
--   select reserve_line_push('2000-01', 3, 2);   -- returns 2; a second run returns 0
--   delete from line_push_month where month = '2000-01';
--   select sync_line_usage('2000-01', null, null);  -- creates the row with line_used null and checked_at set (a failed LINE read is stamped)
--   select * from line_push_month where month = '2000-01';
--   delete from line_push_month where month = '2000-01';
--   select tgname from pg_trigger where tgname = 'sessions_line_notify_off';  -- returns 1 row
