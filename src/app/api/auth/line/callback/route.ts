import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { audit, db } from "@/lib/db";
import { env } from "@/lib/env";

const fail = (reason: string) => NextResponse.redirect(`${env.siteUrl}/login?error=${reason}`, 302);

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const jar = await cookies();
  const expectedState = jar.get("line_state")?.value;
  const nonce = jar.get("line_nonce")?.value;
  jar.delete("line_state");
  jar.delete("line_nonce");
  if (!code || !state || !expectedState || state !== expectedState) return fail("state");

  // 1) exchange code for tokens
  const tokenRes = await fetch("https://api.line.me/oauth2/v2.1/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${env.siteUrl}/api/auth/line/callback`,
      client_id: env.lineChannelId,
      client_secret: env.lineChannelSecret,
    }),
  });
  if (!tokenRes.ok) return fail("token");
  const tokens = (await tokenRes.json()) as { id_token?: string };
  if (!tokens.id_token) return fail("token");

  // 2) verify the ID token with LINE (checks signature, audience, expiry, nonce)
  const verifyRes = await fetch("https://api.line.me/oauth2/v2.1/verify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ id_token: tokens.id_token, client_id: env.lineChannelId, ...(nonce ? { nonce } : {}) }),
  });
  if (!verifyRes.ok) return fail("verify");
  const profile = (await verifyRes.json()) as { sub: string; name?: string; picture?: string };
  const lineId = profile.sub;
  const name = profile.name ?? null;
  const picture = profile.picture ?? null;

  const isSuper = lineId === env.superAdminLineId;
  const { data: existing } = await db().from("organizers").select("id,status,display_name").eq("line_user_id", lineId).maybeSingle();

  let organizerId: string;
  if (isSuper) {
    const { data, error } = await db()
      .from("organizers")
      .upsert({ line_user_id: lineId, display_name: name, picture_url: picture, role: "super_admin", status: "active", last_login_at: new Date().toISOString() }, { onConflict: "line_user_id" })
      .select("id")
      .single();
    if (error || !data) return fail("db");
    organizerId = data.id;
  } else if (existing && existing.status === "active") {
    await db().from("organizers").update({ display_name: name, picture_url: picture, last_login_at: new Date().toISOString() }).eq("id", existing.id);
    organizerId = existing.id;
  } else if (existing) {
    await audit({ id: existing.id, display_name: name }, "login_blocked_suspended", lineId);
    return fail("suspended");
  } else {
    // not allowlisted: record an access request only (trigger keeps the latest 20)
    const { data: prev } = await db().from("access_requests").select("attempts").eq("line_user_id", lineId).maybeSingle();
    await db()
      .from("access_requests")
      .upsert({ line_user_id: lineId, display_name: name, picture_url: picture, attempts: (prev?.attempts ?? 0) + 1, requested_at: new Date().toISOString() }, { onConflict: "line_user_id" });
    return fail("not_allowed");
  }

  await audit({ id: organizerId, display_name: name }, "login");
  const token = await createSessionToken(organizerId);
  const res = NextResponse.redirect(`${env.siteUrl}${isSuper ? "/admin" : "/home"}`, 302);
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions);
  return res;
}
