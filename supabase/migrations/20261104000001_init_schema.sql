-- Badminton ก๊วน v1 schema
-- All access goes through Next.js server routes using the service role key.
-- RLS is enabled on every table with NO policies, so anon/authenticated roles
-- can neither read nor write anything through the Data API.

create extension if not exists pgcrypto;

-- organizers: super admin + allowlisted organizers
create table public.organizers (
  id uuid primary key default gen_random_uuid(),
  line_user_id text not null unique,
  display_name text,
  picture_url text,
  role text not null default 'organizer' check (role in ('super_admin','organizer')),
  status text not null default 'active' check (status in ('active','suspended')),
  note text,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

-- saved roster per organizer
create table public.players (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizers(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 40),
  level text not null check (level in ('BG','N','S','P')),
  created_at timestamptz not null default now(),
  unique (organizer_id, nickname)
);
create index players_organizer_idx on public.players(organizer_id);

-- one ก๊วน event
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  play_date date not null default current_date,
  start_time time,
  end_time time,
  location text,
  courts int not null default 3 check (courts between 1 and 10),
  total_price numeric(10,2) not null default 0 check (total_price >= 0),
  share_code text not null unique,
  status text not null default 'scheduled' check (status in ('scheduled','live','ended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sessions_organizer_idx on public.sessions(organizer_id, play_date desc);

-- players inside one session
create table public.session_players (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  level text not null check (level in ('BG','N','S','P')),
  status text not null default 'waiting' check (status in ('waiting','playing','resting','left')),
  games_played int not null default 0,
  queued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (session_id, player_id)
);
create index session_players_session_idx on public.session_players(session_id);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  court_no int not null check (court_no between 1 and 10),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'playing' check (status in ('playing','finished','cancelled'))
);
create index matches_session_idx on public.matches(session_id, status);
-- only one live match per court
create unique index matches_one_live_per_court on public.matches(session_id, court_no) where status = 'playing';

create table public.match_players (
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  team text not null check (team in ('A','B')),
  primary key (match_id, player_id)
);
create index match_players_player_idx on public.match_players(player_id);

-- LINE users who tried to log in but are not allowlisted (latest 20 kept)
create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  line_user_id text not null unique,
  display_name text,
  picture_url text,
  attempts int not null default 1,
  requested_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.organizers(id) on delete set null,
  actor_name text,
  action text not null,
  target text,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs(created_at desc);

-- RLS on, no policies => deny all for anon/authenticated
alter table public.organizers enable row level security;
alter table public.players enable row level security;
alter table public.sessions enable row level security;
alter table public.session_players enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.access_requests enable row level security;
alter table public.audit_logs enable row level security;

revoke all on all tables in schema public from anon, authenticated;
