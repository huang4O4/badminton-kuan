/**
 * Player (non-organizer) LINE login: pure helpers, no I/O of their own, so they can be unit-tested.
 * The organizer login (allowlist, access requests) is a separate path and is never reached from here.
 */
export const SHARE_CODE_RE = /^[a-z0-9]{6,16}$/;

/** OAuth `state` for a player login on one share page: "p.<code>.<random>". Organizer logins use a bare uuid. */
export function playerLoginState(code: string, random: string): string {
  if (!SHARE_CODE_RE.test(code)) throw new Error("bad share code");
  return `p.${code}.${random}`;
}

/** Which flow a (cookie-verified) state belongs to. Anything not a well-formed player state is the organizer flow. */
export function loginFlow(state: string): { kind: "player"; code: string } | { kind: "organizer" } {
  const m = /^p\.([a-z0-9]{6,16})\.[A-Za-z0-9-]{8,}$/.exec(state);
  return m ? { kind: "player", code: m[1] } : { kind: "organizer" };
}

export interface LineProfile {
  lineId: string;
  name: string | null;
  picture: string | null;
  /** LINE OA friendship at login (JWT claim); undefined when unknown */
  friend?: boolean;
}

/** Minimal slice of the Supabase client used by the player login. */
export interface PlayersTableClient {
  from(table: "players"): { update(patch: Record<string, unknown>): { eq(col: string, v: string): PromiseLike<{ error: { message: string } | null }> } };
}

/**
 * Player login callback work: refresh the LINE name/picture on every roster entry linked to this LINE account.
 * Touches only `players`: never creates an organizer, an access request or an allowlist entry.
 */
export async function completePlayerLogin(client: PlayersTableClient, p: LineProfile): Promise<void> {
  const { error } = await client.from("players").update({ line_name: p.name, picture_url: p.picture }).eq("line_user_id", p.lineId);
  if (error) throw new Error(error.message);
}

/** Who may end (and pick the winner of) a game from the share page: the session's organizer, or one of its 4 players. */
export function canEndMatch(matchPlayerIds: string[], viewer: { isOrganizer: boolean; playerId: string | null }): boolean {
  if (viewer.isOrganizer) return true;
  return viewer.playerId !== null && matchPlayerIds.includes(viewer.playerId);
}
