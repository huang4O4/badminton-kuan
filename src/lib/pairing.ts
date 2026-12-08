/** A player who can be put on court. */
export interface QueuePlayer {
  playerId: string;
  /** pairing points = place in the ก๊วน's level list (1 = weakest); null = ยังไม่มีระดับ, never auto-picked */
  points: number | null;
  status: "waiting" | "playing" | "resting" | "left";
  /** status "playing" in a started game and not yet lined up on a รอเริ่ม court: may be picked for the next team */
  busy?: boolean;
  gamesPlayed: number;
  /** epoch ms — when the player joined the back of the queue */
  queuedAt: number;
}

/** Past matches in this session, used to avoid repeat partners/opponents. */
export interface PastMatch {
  teamA: string[];
  teamB: string[];
}

export interface Split {
  teamA: [string, string];
  teamB: [string, string];
  sumA: number;
  sumB: number;
  diff: number;
  partnerRepeats: number;
  opponentRepeats: number;
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export interface History {
  partners: Map<string, number>;
  opponents: Map<string, number>;
}

export function buildHistory(matches: PastMatch[]): History {
  const partners = new Map<string, number>();
  const opponents = new Map<string, number>();
  const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const m of matches) {
    for (const team of [m.teamA, m.teamB]) {
      for (let i = 0; i < team.length; i++)
        for (let j = i + 1; j < team.length; j++) inc(partners, pairKey(team[i], team[j]));
    }
    for (const a of m.teamA) for (const b of m.teamB) inc(opponents, pairKey(a, b));
  }
  return { partners, opponents };
}

/** Queue order: fewest games first, then longest waiting. Resting/playing/left and players with no level are skipped. */
export function sortQueue<T extends QueuePlayer>(players: T[]): T[] {
  return players
    .filter((p) => p.status === "waiting" && p.points !== null)
    .sort((a, b) => a.gamesPlayed - b.gamesPlayed || a.queuedAt - b.queuedAt || a.playerId.localeCompare(b.playerId));
}

export function selectNextFour<T extends QueuePlayer>(players: T[]): T[] | null {
  const q = sortQueue(players);
  return q.length >= 4 ? q.slice(0, 4) : null;
}

/** All 3 ways to split 4 players into 2 doubles teams, scored. */
export function scoreSplits(four: { playerId: string; points: number | null }[], history: History): Split[] {
  if (four.length !== 4) throw new Error("need exactly 4 players");
  const [p0, p1, p2, p3] = four;
  const combos: [typeof p0, typeof p0, typeof p0, typeof p0][] = [
    [p0, p1, p2, p3],
    [p0, p2, p1, p3],
    [p0, p3, p1, p2],
  ];
  return combos.map(([a1, a2, b1, b2]) => {
    const sumA = (a1.points ?? 0) + (a2.points ?? 0);
    const sumB = (b1.points ?? 0) + (b2.points ?? 0);
    const partnerRepeats =
      (history.partners.get(pairKey(a1.playerId, a2.playerId)) ?? 0) +
      (history.partners.get(pairKey(b1.playerId, b2.playerId)) ?? 0);
    let opponentRepeats = 0;
    for (const a of [a1, a2]) for (const b of [b1, b2]) opponentRepeats += history.opponents.get(pairKey(a.playerId, b.playerId)) ?? 0;
    return {
      teamA: [a1.playerId, a2.playerId],
      teamB: [b1.playerId, b2.playerId],
      sumA,
      sumB,
      diff: Math.abs(sumA - sumB),
      partnerRepeats,
      opponentRepeats,
    };
  });
}

/**
 * Rank splits: smallest point difference first; ties broken by fewer repeat
 * partners, then fewer repeat opponents, then random (rng injectable for tests).
 */
export function rankSplits(splits: Split[], rng: () => number = Math.random): Split[] {
  const withR = splits.map((s) => ({ s, r: rng() }));
  withR.sort(
    (x, y) =>
      x.s.diff - y.s.diff ||
      x.s.partnerRepeats - y.s.partnerRepeats ||
      x.s.opponentRepeats - y.s.opponentRepeats ||
      x.r - y.r,
  );
  return withR.map((x) => x.s);
}

export function bestSplit(four: { playerId: string; points: number | null }[], history: History, rng?: () => number): Split {
  return rankSplits(scoreSplits(four, history), rng)[0];
}

const splitKey = (s: { teamA: string[]; teamB: string[] }) => {
  const a = [...s.teamA].sort().join(",");
  const b = [...s.teamB].sort().join(",");
  return [a, b].sort().join(" vs ");
};

/** Re-roll: best split among the same 4 that is different from the current one. */
export function rerollSplit(
  four: { playerId: string; points: number | null }[],
  current: { teamA: string[]; teamB: string[] },
  history: History,
  rng?: () => number,
): Split {
  const ranked = rankSplits(scoreSplits(four, history), rng);
  const cur = splitKey(current);
  return ranked.find((s) => splitKey(s) !== cur) ?? ranked[0];
}

/** Pick next 4 from the queue and split them into balanced teams. */
export function makeMatch<T extends QueuePlayer>(players: T[], history: History, rng?: () => number) {
  const four = selectNextFour(players);
  if (!four) return null;
  return bestSplit(four, history, rng);
}

/** Equal split of the total price, rounded up to whole baht. */
export function perPersonCost(totalPrice: number, headcount: number): number {
  if (headcount <= 0 || totalPrice <= 0) return 0;
  return Math.ceil(totalPrice / headcount);
}

/** A waiting team the organizer arranged for one court. May be incomplete after someone rested or left. */
export interface Reservation {
  teamA: string[];
  teamB: string[];
}

/** Next 4 the system would auto-pick: queue order, skipping anyone reserved for a court. */
export function nextAutoFour<T extends QueuePlayer>(players: T[], reserved: Set<string>): T[] | null {
  return selectNextFour(players.filter((p) => !reserved.has(p.playerId)));
}

function scoreTeams(teamA: string[], teamB: string[], levelOf: Map<string, number | null>, history: History): Split {
  const pts = (ids: string[]) => ids.reduce((a, id) => a + (levelOf.get(id) ?? 0), 0);
  const sumA = pts(teamA);
  const sumB = pts(teamB);
  let opponentRepeats = 0;
  for (const a of teamA) for (const b of teamB) opponentRepeats += history.opponents.get(pairKey(a, b)) ?? 0;
  return {
    teamA: teamA as [string, string],
    teamB: teamB as [string, string],
    sumA,
    sumB,
    diff: Math.abs(sumA - sumB),
    partnerRepeats: (history.partners.get(pairKey(teamA[0], teamA[1])) ?? 0) + (history.partners.get(pairKey(teamB[0], teamB[1])) ?? 0),
    opponentRepeats,
  };
}

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest]));
}

/**
 * Who goes on a court next.
 *  - A complete reservation is used as arranged.
 *  - An incomplete one keeps its players on their sides and fills the gaps from the queue (best balance).
 *  - No reservation: next balanced 4 from the queue. Players reserved for any court are never auto-picked.
 * Returns null when there are not enough people.
 */
export function pickForCourt<T extends QueuePlayer>(
  players: T[],
  reserved: Set<string>,
  reservation: Reservation | null,
  history: History,
  rng?: () => number,
): Split | null {
  const levelOf = new Map(players.map((p) => [p.playerId, p.points]));
  const waiting = new Set(players.filter((p) => p.status === "waiting" && p.points !== null).map((p) => p.playerId));
  // the DB (claim_queue_team) refuses a claim unless every waiting member of the team is in the split, so keep all of them
  const keepA = (reservation?.teamA ?? []).filter((id) => waiting.has(id)).slice(0, 2);
  const keepB = (reservation?.teamB ?? []).filter((id) => waiting.has(id)).slice(0, 2);
  if (!keepA.length && !keepB.length) return pickFromEveryone(players, reserved, history, rng);
  if (keepA.length === 2 && keepB.length === 2) return scoreTeams(keepA, keepB, levelOf, history);
  const need = 4 - keepA.length - keepB.length;
  const fill = sortQueue(players.filter((p) => !reserved.has(p.playerId))).slice(0, need);
  if (fill.length < need) return null;
  const slots: ("A" | "B")[] = [...Array(2 - keepA.length).fill("A"), ...Array(2 - keepB.length).fill("B")];
  const options = permutations(fill.map((p) => p.playerId)).map((perm) => {
    const a = [...keepA];
    const b = [...keepB];
    perm.forEach((id, i) => (slots[i] === "A" ? a : b).push(id));
    return scoreTeams(a, b, levelOf, history);
  });
  return rankSplits(options, rng)[0];
}

/**
 * Next balanced 4 from everyone: people waiting AND people still in a started game (`busy`), so courts mix instead
 * of the 4 who just finished being put straight back together. Rules:
 *  - fewest games first (a busy player's current game counts): anyone with fewer games than the 4th in line is in;
 *  - the rest are the longest-waiting free players plus, possibly, the first few busy ones (never skipping someone
 *    who has waited longer in the same group);
 *  - among those options: best balance and fewest repeat partners/opponents, then fewest busy players.
 * A group with busy players goes on a court as รอเริ่ม and waits for them (▶ locked). Not reserved, has a level.
 */
export function pickFromEveryone<T extends QueuePlayer>(players: T[], reserved: Set<string>, history: History, rng: () => number = Math.random): Split | null {
  const eff = (p: T) => p.gamesPlayed + (p.busy ? 1 : 0);
  const cand = players
    .filter((p) => p.points !== null && !reserved.has(p.playerId) && (p.status === "waiting" || (p.status === "playing" && p.busy)))
    .sort((a, b) => eff(a) - eff(b) || Number(!!a.busy) - Number(!!b.busy) || a.queuedAt - b.queuedAt || a.playerId.localeCompare(b.playerId));
  if (cand.length < 4) return null;
  const g = eff(cand[3]);
  const must = cand.filter((p) => eff(p) < g);
  const free = cand.filter((p) => eff(p) === g && !p.busy);
  const busy = cand.filter((p) => eff(p) === g && p.busy);
  const need = 4 - must.length;
  let best: { split: Split; score: number; busy: number } | null = null;
  for (let k = 0; k <= need; k++) {
    if (need - k > free.length || k > busy.length) continue;
    const four = [...must, ...free.slice(0, need - k), ...busy.slice(0, k)];
    const split = rankSplits(scoreSplits(four, history), rng)[0];
    const nBusy = four.filter((p) => p.busy).length;
    const score = split.diff + 2 * (split.partnerRepeats + split.opponentRepeats) + nBusy;
    if (!best || score < best.score || (score === best.score && nBusy < best.busy)) best = { split, score, busy: nBusy };
  }
  return best!.split;
}
