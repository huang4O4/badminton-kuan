/**
 * Ranking for one ก๊วน (session) only. Counts finished games that have a recorded winner; cancelled games and
 * old games without a winner never count. Sorted by wins, then win rate; players with fewer than MIN_GAMES
 * counted games are listed after the ranked ones as "ยังไม่ติดอันดับ". Pure (no I/O).
 */
export const MIN_GAMES = 3;

export interface ResultMatch {
  winner: "A" | "B" | null;
  teamA: string[];
  teamB: string[];
}

export interface RankRow<P> {
  player: P;
  wins: number;
  losses: number;
  matches: number;
  /** 0..1 (0 when no games) */
  winRate: number;
  /** 1-based; equal wins and win rate share a rank. null = not ranked yet */
  rank: number | null;
}

export function computeRanking<P extends { playerId: string; nickname: string }>(players: P[], matches: ResultMatch[]): { ranked: RankRow<P>[]; unranked: RankRow<P>[] } {
  const w = new Map<string, number>();
  const l = new Map<string, number>();
  const inc = (m: Map<string, number>, id: string) => m.set(id, (m.get(id) ?? 0) + 1);
  for (const m of matches) {
    if (m.winner !== "A" && m.winner !== "B") continue;
    const [won, lost] = m.winner === "A" ? [m.teamA, m.teamB] : [m.teamB, m.teamA];
    won.forEach((id) => inc(w, id));
    lost.forEach((id) => inc(l, id));
  }
  const rows: RankRow<P>[] = players.map((p) => {
    const wins = w.get(p.playerId) ?? 0;
    const losses = l.get(p.playerId) ?? 0;
    const n = wins + losses;
    return { player: p, wins, losses, matches: n, winRate: n ? wins / n : 0, rank: null };
  });
  const byName = (a: RankRow<P>, b: RankRow<P>) => a.player.nickname.localeCompare(b.player.nickname, "th");
  const ranked = rows.filter((r) => r.matches >= MIN_GAMES).sort((a, b) => b.wins - a.wins || b.winRate - a.winRate || byName(a, b));
  ranked.forEach((r, i) => {
    const prev = ranked[i - 1];
    r.rank = prev && prev.wins === r.wins && prev.winRate === r.winRate ? prev.rank : i + 1;
  });
  const unranked = rows.filter((r) => r.matches < MIN_GAMES).sort((a, b) => b.matches - a.matches || b.wins - a.wins || byName(a, b));
  return { ranked, unranked };
}

/** รีเซ็ตแรงค์: a game counts for the ranking only if it ended after the session's rank reset (if any). */
export function countsForRank(endedAt: string | null, resetAt: string | null): boolean {
  if (!resetAt) return true;
  return endedAt !== null && new Date(endedAt).getTime() > new Date(resetAt).getTime();
}

export const pct = (r: { winRate: number; matches: number }) => (r.matches ? `${Math.round(r.winRate * 100)}%` : "–");
