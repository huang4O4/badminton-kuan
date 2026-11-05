/**
 * When a session goes live (start or reopen), every waiting player's wait clock restarts at the
 * start time. Players were added while the session was still "scheduled" (often hours or days
 * earlier), or still carry the queue time from the last game of an ended session, so their raw
 * queued_at would show a huge "รอ N น.". Queue order is kept: same relative order, 1 ms apart.
 */
export type QueueStamp = { id: string; status: string; queuedAt: string };

export function requeueAtStart(players: QueueStamp[], startMs: number): { id: string; queuedAt: string }[] {
  return players
    .map((p, i) => ({ p, i, t: new Date(p.queuedAt).getTime() }))
    .filter((x) => x.p.status === "waiting")
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map((x, rank) => ({ id: x.p.id, queuedAt: new Date(startMs + rank).toISOString() }));
}
