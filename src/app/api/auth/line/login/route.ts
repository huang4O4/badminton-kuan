import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { env } from "@/lib/env";
import { lineConfigured } from "@/lib/line-push";
import { playerLoginState, SHARE_CODE_RE } from "@/lib/player-flow";

/** Organizer login; with ?player=<share code> it is a player login for that share page instead (see callback). */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("player");
  const state = code && SHARE_CODE_RE.test(code) ? playerLoginState(code, crypto.randomUUID()) : crypto.randomUUID();
  const nonce = crypto.randomUUID();
  const jar = await cookies();
  const opts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 600 };
  jar.set("line_state", state, opts);
  jar.set("line_nonce", nonce, opts);
  const url = new URL("https://access.line.me/oauth2/v2.1/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", env.lineChannelId);
  url.searchParams.set("redirect_uri", `${env.siteUrl}/api/auth/line/callback`);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "profile openid");
  url.searchParams.set("nonce", nonce);
  // ask the user to add the LINE OA as a friend during login (turn notifications); only when LINE notify is configured
  if (lineConfigured()) url.searchParams.set("bot_prompt", "aggressive");
  return Response.redirect(url.toString(), 302);
}
