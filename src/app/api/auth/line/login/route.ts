import { cookies } from "next/headers";
import { env } from "@/lib/env";

export async function GET() {
  const state = crypto.randomUUID();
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
  return Response.redirect(url.toString(), 302);
}
