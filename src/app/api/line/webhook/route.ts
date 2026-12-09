import { env } from "@/lib/env";
import { lineConfigured } from "@/lib/line-push";
import { setFriend } from "@/lib/line-notify";
import { friendEvents, verifyLineSignature } from "@/lib/line-webhook";

/** LINE Messaging API webhook. Called by LINE's servers, so no same-origin check; the signature is the auth. */
export async function POST(req: Request): Promise<Response> {
  if (!lineConfigured()) return new Response(null, { status: 404 });
  const secret = env.lineMessagingSecret!;

  const raw = await req.text();
  if (!verifyLineSignature(secret, raw, req.headers.get("x-line-signature"))) {
    console.log("[line] webhook: bad signature (check LINE_MESSAGING_SECRET)");
    return new Response(null, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 200 });
  }

  // LINE retries on non-2xx, so a DB failure must not change the status.
  const events = friendEvents(body);
  console.log(`[line] webhook: ${events.length} follow/unfollow event(s)`);
  for (const { userId, friend } of events) {
    try {
      await setFriend(userId, friend);
    } catch (e) {
      console.error(`[line] webhook ${e instanceof Error ? e.name : "error"}`);
    }
  }
  return new Response(null, { status: 200 });
}
