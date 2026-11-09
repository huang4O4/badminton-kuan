import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { PLAYER_COOKIE } from "@/lib/player-auth";
import { SHARE_CODE_RE } from "@/lib/player-flow";

/** Player logout (organizer session untouched). Goes back to the share page it came from. */
export async function POST(req: NextRequest) {
  const code = (await req.formData().catch(() => null))?.get("from");
  const to = typeof code === "string" && SHARE_CODE_RE.test(code) ? `/s/${code}` : "/";
  const res = NextResponse.redirect(`${env.siteUrl}${to}`, 303);
  res.cookies.delete(PLAYER_COOKIE);
  return res;
}
