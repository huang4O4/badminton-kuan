import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { env } from "./env";
import type { LineProfile } from "./player-flow";

/** Player session: its own cookie and token type, so it can never pass as an organizer session (see getCurrentUser). */
export const PLAYER_COOKIE = "kuan_player";
const MAX_AGE = 60 * 60 * 24 * 30;
const key = () => new TextEncoder().encode(env.sessionSecret);

export async function createPlayerToken(p: LineProfile): Promise<string> {
  // `friend` only when known, so a token with an unknown flag is the same as before
  return new SignJWT({ typ: "player", name: p.name, picture: p.picture, ...(p.friend !== undefined ? { friend: p.friend } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(p.lineId)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(key());
}

export const playerCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: MAX_AGE };

/** The logged-in LINE player account (not an organizer), or null. */
export async function getPlayerAccount(): Promise<LineProfile | null> {
  const token = (await cookies()).get(PLAYER_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (payload.typ !== "player" || !payload.sub) return null;
    return {
      lineId: payload.sub,
      name: typeof payload.name === "string" ? payload.name : null,
      picture: typeof payload.picture === "string" ? payload.picture : null,
      friend: typeof payload.friend === "boolean" ? payload.friend : undefined,
    };
  } catch {
    return null;
  }
}
