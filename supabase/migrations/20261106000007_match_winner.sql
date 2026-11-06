-- Ranking per ก๊วน: record who won each finished game. Additive only.
--  * matches.winner_team: 'A' | 'B'; null for cancelled games and for games finished before this migration
--    (those never count toward the ranking).
--  * finish_game_won: end a started game with a winner, atomically (same rules as finish_game).
--  * set_match_winner: organizer fixes the winner of an already finished game.

alter table public.matches add column if not exists winner_team text check (winner_team in ('A','B'));

create or replace function public.finish_game_won(p_session uuid, p_match uuid, p_winner text)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  if p_winner not in ('A', 'B') then raise exception 'BAD_WINNER'; end if;
  if not finish_game(p_session, p_match, 'finished') then return false; end if;
  update matches set winner_team = p_winner where id = p_match and session_id = p_session;
  return true;
end;
$$;

create or replace function public.set_match_winner(p_session uuid, p_match uuid, p_winner text)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  if p_winner not in ('A', 'B') then raise exception 'BAD_WINNER'; end if;
  update matches set winner_team = p_winner where id = p_match and session_id = p_session and status = 'finished';
  return found;
end;
$$;

revoke execute on function public.finish_game_won(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.set_match_winner(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.finish_game_won(uuid, uuid, text) to service_role;
grant execute on function public.set_match_winner(uuid, uuid, text) to service_role;
