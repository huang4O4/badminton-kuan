import "server-only";
import { after } from "next/server";
import { db } from "./db";
import { env } from "./env";
import type { Organizer } from "./auth";
import { getBotFriend, getFriendFlag, getLineUsage, lineConfigured, lineMonthlyLimit, pushText } from "./line-push";
import { adoptedFloor, bangkokMonth, needsSync, placementText, sidesFor } from "./line-rules";
import { busyInMatch, type LiveRow } from "./reservations";
import type { LineAdmin } from "./types";

/**
 * LINE turn notifications. Nothing here ever throws into the engine (except setFriend, whose caller is the webhook):
 * every LINE / DB failure is caught and logged with a `[line]` prefix, without raw error messages (they may echo
 * the channel token). No retries: a lost message is acceptable, a duplicate or a quota overrun is not.
 */

type DbError = { code?: string } | null;
type MatchRow = LiveRow & { match_players: { player_id: string; team: "A" | "B" }[] };
type PlayerRow = { id: string; nickname: string; line_user_id: string | null; line_friend: boolean };

/** A DB failure at a named step; carries the Postgres code only, never the message. */
class LineDbError extends Error {
  constructor(step: string, error: DbError) {
    super(`${step}${error?.code ? ` ${error.code}` : ""}`);
    this.name = "LineDbError";
  }
}

function errText(e: unknown): string {
  if (e instanceof LineDbError) return `${e.name} ${e.message}`;
  return e instanceof Error ? e.name : "error";
}

/** Schedule notifyPlacement after the response is sent. Never throws. */
export function notifyLater(sessionId: string, matchId: string, playerIds: string[]): void {
  if (!lineConfigured()) return;
  try {
    after(() => notifyPlacement(sessionId, matchId, playerIds));
    console.log(`[line] scheduled match ${matchId} for ${playerIds.length} player(s)`);
  } catch (e) {
    console.error(`[line] schedule ${errText(e)}`);
  }
}

/**
 * Claim (match, player) pairs in line_notified BEFORE sending, so a message goes out at most once. Returns the ids
 * this call inserted, in the given order. If the bulk upsert fails, falls back to one insert per player and treats
 * 23505 (unique violation) as "already notified".
 */
async function claim(matchId: string, ids: string[]): Promise<string[]> {
  const { data, error } = await db()
    .from("line_notified")
    .upsert(
      ids.map((id) => ({ match_id: matchId, player_id: id })),
      { onConflict: "match_id,player_id", ignoreDuplicates: true },
    )
    .select("player_id");
  if (!error) {
    const got = new Set(((data ?? []) as { player_id: string }[]).map((r) => r.player_id));
    return ids.filter((id) => got.has(id));
  }
  console.error(`[line] dedupe upsert failed ${error.code ?? ""}, inserting one by one`);
  const claimed: string[] = [];
  for (const id of ids) {
    const { error: e } = await db().from("line_notified").insert({ match_id: matchId, player_id: id });
    if (!e) claimed.push(id);
    else if (e.code !== "23505") console.error(`[line] dedupe insert failed ${e.code ?? ""} ${id}`);
  }
  return claimed;
}

/**
 * Players with a LINE id but line_friend !== true may have added the OA before the Login channel was linked to it.
 * Ask the Messaging API (profile lookup, free) and, for each confirmed friend, store line_friend=true on every row
 * with that LINE id and mark the given rows as friends for this placement (even if the store fails). false / null
 * leave the rows as they are. Never throws.
 */
async function recheckFriends(rows: (PlayerRow | undefined)[]): Promise<void> {
  const todo = rows.filter((p): p is PlayerRow => !!p?.line_user_id && p.line_friend !== true);
  const lineIds = [...new Set(todo.map((p) => p.line_user_id!))];
  if (lineIds.length === 0) return;
  const results = await Promise.all(lineIds.map((id) => getBotFriend(id).catch(() => null)));
  const friends = lineIds.filter((_, i) => results[i] === true);
  await Promise.all(
    friends.map(async (lineId) => {
      try {
        const { error } = await db().from("players").update({ line_friend: true }).eq("line_user_id", lineId);
        if (error) throw new LineDbError("friend recheck players", error);
      } catch (e) {
        console.error(`[line] friend recheck store ${errText(e)}`);
      }
    }),
  );
  const now = new Set(friends);
  for (const p of todo) if (now.has(p.line_user_id!)) p.line_friend = true;
  console.log(`[line] friend recheck: checked ${lineIds.length}, now friends ${friends.length}`);
}

/** Push "ถึงคิวคุณแล้ว" to the LINE friends among `playerIds` placed in `matchId`. Never rejects. */
export async function notifyPlacement(sessionId: string, matchId: string, playerIds: string[]): Promise<void> {
  try {
    if (!lineConfigured()) return;

    const { data: s, error: se } = await db().from("sessions").select("line_notify,share_code").eq("id", sessionId).maybeSingle();
    if (se) throw new LineDbError("sessions", se);
    const session = s as { line_notify: boolean; share_code: string } | null;
    if (session?.line_notify !== true) {
      console.log(`[line] skip: switch off for session ${sessionId}`);
      return;
    }

    const { data: lm, error: me } = await db()
      .from("matches")
      .select("id,court_no,started,match_players(player_id,team)")
      .eq("session_id", sessionId)
      .eq("status", "playing");
    if (me) throw new LineDbError("matches", me);
    const live = (lm ?? []) as MatchRow[];
    const match = live.find((m) => m.id === matchId);
    if (!match) {
      console.log(`[line] skip: match ${matchId} no longer playing`);
      return;
    }

    const busy = busyInMatch(live, matchId).map((b) => b.playerId);
    const inMatch = new Set(match.match_players.map((mp) => mp.player_id));
    const { data: ps, error: pe } = await db()
      .from("players")
      .select("id,nickname,line_user_id,line_friend")
      .in("id", [...new Set([...inMatch, ...busy])]);
    if (pe) throw new LineDbError("players", pe);
    const byId = new Map(((ps ?? []) as PlayerRow[]).map((p) => [p.id, p]));
    await recheckFriends(playerIds.filter((id) => inMatch.has(id)).map((id) => byId.get(id)));

    const eligible = playerIds.filter((id) => {
      const p = byId.get(id);
      return inMatch.has(id) && !!p?.line_user_id && p.line_friend === true;
    });
    if (eligible.length === 0) {
      const rows = playerIds.map((id) => byId.get(id));
      const withLine = rows.filter((p) => !!p?.line_user_id).length;
      const friends = rows.filter((p) => p?.line_friend === true).length;
      console.log(`[line] skip: no OA friends in match ${matchId} (players ${playerIds.length}, with LINE ${withLine}, friends ${friends})`);
      return;
    }

    const claimed = await claim(matchId, eligible);
    if (claimed.length === 0) {
      console.log(`[line] skip: already notified for match ${matchId}`);
      return;
    }

    const month = bangkokMonth(new Date());
    const limit = lineMonthlyLimit();
    const { data: mr, error: mre } = await db().from("line_push_month").select("checked_at").eq("month", month).maybeSingle();
    if (mre) throw new LineDbError("line_push_month", mre);
    if (needsSync((mr as { checked_at: string | null } | null)?.checked_at ?? null, Date.now())) {
      const u = await getLineUsage();
      const args = u
        ? { p_month: month, p_floor: adoptedFloor(limit, u), p_line_used: u.used }
        : { p_month: month, p_floor: null, p_line_used: null };
      const { error } = await db().rpc("sync_line_usage", args);
      if (error) throw new LineDbError("sync_line_usage", error);
    }

    const { data: g, error: ge } = await db().rpc("reserve_line_push", { p_month: month, p_n: claimed.length, p_limit: limit });
    if (ge) throw new LineDbError("reserve_line_push", ge);
    const granted = Math.max(0, Math.min(Number(g ?? 0) || 0, claimed.length));
    if (granted < claimed.length) console.error(`[line] quota: skipped ${claimed.slice(granted).join(",")}`);

    const name = (id: string) => byId.get(id)?.nickname;
    const named = (ids: string[]) => ids.map(name).filter((n): n is string => !!n);
    const url = `${env.siteUrl}/s/${session.share_code}`;
    for (const id of claimed.slice(0, granted)) {
      const sides = sidesFor(id, match.match_players);
      const partner = named(sides.partner);
      const opponents = named(sides.opponents);
      if (partner.length === 0 || opponents.length === 0) {
        console.error(`[line] notify: no partner/opponents for ${id} in ${matchId}, skipped`);
        continue;
      }
      const text = placementText({
        court: match.court_no,
        partner,
        opponents,
        waitFor: named(busy.filter((b) => b !== id)),
        url,
      });
      const r = await pushText(byId.get(id)!.line_user_id!, text);
      if (r === "quota") {
        const { error } = await db().from("line_push_month").update({ exhausted: true }).eq("month", month);
        if (error) console.error(`[line] mark exhausted failed ${error.code ?? ""}`);
        break;
      }
      if (r === "failed") console.error(`[line] notify: push to ${id} failed`);
      else if (r === "sent") console.log(`[line] sent to ${id} (court ${match.court_no})`);
    }
  } catch (e) {
    console.error(`[line] notify ${errText(e)}`);
  }
}

/** super_admin panel numbers for this month and this ก๊วน. Null for anyone else, when unconfigured, or on error. */
export async function lineAdminInfo(user: Pick<Organizer, "role">, sessionId: string): Promise<LineAdmin | null> {
  try {
    if (user.role !== "super_admin" || !lineConfigured()) return null;
    const month = bangkokMonth(new Date());
    const [{ data: row, error: re }, { data: sps, error: se }] = await Promise.all([
      db().from("line_push_month").select("sent,exhausted").eq("month", month).maybeSingle(),
      db().from("session_players").select("status,players(line_friend)").eq("session_id", sessionId).neq("status", "left"),
    ]);
    if (re) throw new LineDbError("line_push_month", re);
    if (se) throw new LineDbError("session_players", se);
    const r = row as { sent: number; exhausted: boolean } | null;
    const list = (sps ?? []) as unknown as { players: { line_friend: boolean } | { line_friend: boolean }[] | null }[];
    const isFriend = (p: (typeof list)[number]["players"]) => (Array.isArray(p) ? p[0] : p)?.line_friend === true;
    return {
      sent: r?.sent ?? 0,
      limit: lineMonthlyLimit(),
      exhausted: r?.exhausted ?? false,
      friends: list.filter((x) => isFriend(x.players)).length,
      players: list.length,
    };
  } catch (e) {
    console.error(`[line] admin info ${errText(e)}`);
    return null;
  }
}

/**
 * On LINE login: read the friendship flag with the login access token and store it on every players row with that
 * LINE id. Returns the flag (for the player JWT), or null when unconfigured, no token, LINE error, or any failure.
 */
export async function syncFriendOnLogin(accessToken: string | undefined, lineId: string): Promise<boolean | null> {
  try {
    if (!lineConfigured() || !accessToken) return null;
    const f = await getFriendFlag(accessToken);
    if (f === null) {
      console.log("[line] login friend check: unknown (LINE gave no answer)");
      return null;
    }
    const { data, error } = await db().from("players").update({ line_friend: f }).eq("line_user_id", lineId).select("id");
    if (error) throw new LineDbError("players", error);
    console.log(`[line] login friend check: ${f ? "friend" : "not friend"}, updated ${(data ?? []).length} player row(s)`);
    return f;
  } catch (e) {
    console.error(`[line] friend sync ${errText(e)}`);
    return null;
  }
}

/** Webhook follow / unfollow. Throws on a DB error (the webhook catches it). */
export async function setFriend(lineUserId: string, friend: boolean): Promise<void> {
  const { data, error } = await db().from("players").update({ line_friend: friend }).eq("line_user_id", lineUserId).select("id");
  if (error) throw new LineDbError("setFriend players", error);
  console.log(`[line] webhook ${friend ? "follow" : "unfollow"}: updated ${(data ?? []).length} player row(s)`);
}
