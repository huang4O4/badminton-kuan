import type { RankEntry, SessionPlayerView, SessionState } from "./types";

/**
 * Stats for one player's info sheet: the ranked entry, else the unranked one, else (no counted games yet) a
 * zero-stat entry built from the player's own view. null only when the player isn't found at all. Pure.
 */
export function rankEntryFor(st: Pick<SessionState, "rank" | "players">, playerId: string, fallback?: SessionPlayerView): RankEntry | null {
  const hit = st.rank.ranked.find((r) => r.playerId === playerId) ?? st.rank.unranked.find((r) => r.playerId === playerId);
  if (hit) return hit;
  const p = st.players.find((x) => x.playerId === playerId) ?? (fallback?.playerId === playerId ? fallback : undefined);
  if (!p) return null;
  return { playerId, nickname: p.nickname, pictureUrl: p.pictureUrl, level: p.level, wins: 0, losses: 0, matches: 0, winRate: 0, rank: null };
}
