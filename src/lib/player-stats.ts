import { HttpError } from "@/lib/auth";
import { db } from "@/lib/db";

/** One saved player's record across ALL of this organizer's ก๊วน (the ผู้เล่น page profile sheet). */
export interface PlayerStats {
  /** distinct ก๊วน the player was added to (a session_players row, even if they later left) */
  sessions: number;
  /** finished games played (cancelled games never count; a game with no recorded winner counts here only) */
  games: number;
  wins: number;
  losses: number;
  /** wins / (wins + losses), 0..1; 0 when no decided games (same meaning as ranking.ts) */
  winRate: number;
  /** decided games (wins + losses): pass `{ winRate, matches }` to pct() */
  matches: number;
  /** play_date (YYYY-MM-DD) of the latest ก๊วน with a finished game for this player, or null */
  lastPlayed: string | null;
}

type Res<T> = { data: T; error: { message: string } | null };
function check<T>(res: Res<T>): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHUNK = 100; // keep `in (...)` lists short enough for the PostgREST URL

/** Throws 404 when the player is not one of this organizer's saved players. */
export async function playerStats(organizerId: string, playerId: string): Promise<PlayerStats> {
  if (!UUID.test(playerId)) throw new HttpError(404, "ไม่พบผู้เล่น");
  const p = check(await db().from("players").select("id").eq("id", playerId).eq("organizer_id", organizerId).maybeSingle()) as { id: string } | null;
  if (!p) throw new HttpError(404, "ไม่พบผู้เล่น");

  const sps = check(await db().from("session_players").select("session_id").eq("player_id", playerId)) as { session_id: string }[];
  const joined = [...new Set(sps.map((x) => x.session_id))];
  const sessions: { id: string; play_date: string }[] = [];
  const matches: { session_id: string; winner_team: "A" | "B" | null; match_players: { player_id: string; team: "A" | "B" }[] }[] = [];
  for (let i = 0; i < joined.length; i += CHUNK) {
    const ids = joined.slice(i, i + CHUNK);
    // scoped to this organizer's ก๊วน only
    const ss = check(await db().from("sessions").select("id,play_date").in("id", ids).eq("organizer_id", organizerId)) as { id: string; play_date: string }[];
    sessions.push(...ss);
    if (!ss.length) continue;
    const ms = check(
      await db().from("matches").select("id,session_id,winner_team,match_players(player_id,team)").in("session_id", ss.map((s) => s.id)).eq("status", "finished"),
    ) as typeof matches;
    matches.push(...ms);
  }

  const date = new Map(sessions.map((s) => [s.id, s.play_date]));
  let games = 0, wins = 0, losses = 0;
  let lastPlayed: string | null = null;
  for (const m of matches) {
    const me = m.match_players.find((x) => x.player_id === playerId);
    if (!me) continue;
    games++;
    if (m.winner_team === "A" || m.winner_team === "B") {
      if (m.winner_team === me.team) wins++;
      else losses++;
    }
    const d = date.get(m.session_id) ?? null;
    if (d && (!lastPlayed || d > lastPlayed)) lastPlayed = d;
  }
  const decided = wins + losses;
  return { sessions: sessions.length, games, wins, losses, winRate: decided ? wins / decided : 0, matches: decided, lastPlayed };
}
