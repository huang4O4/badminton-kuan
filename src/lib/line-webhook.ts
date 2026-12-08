import { createHmac, timingSafeEqual } from "node:crypto";

/** LINE signs the raw body with the channel secret (HMAC-SHA256, base64) in x-line-signature. */
export function verifyLineSignature(secret: string, rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const want = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const got = Buffer.from(signature, "base64");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** follow -> true, unfollow -> false; only events whose source is a single user. Everything else is ignored. */
export function friendEvents(body: unknown): { userId: string; friend: boolean }[] {
  const events = (body as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return [];
  const out: { userId: string; friend: boolean }[] = [];
  for (const e of events) {
    const ev = e as { type?: unknown; source?: { type?: unknown; userId?: unknown } | null } | null;
    if (ev?.type !== "follow" && ev?.type !== "unfollow") continue;
    if (ev.source?.type !== "user" || typeof ev.source.userId !== "string") continue;
    out.push({ userId: ev.source.userId, friend: ev.type === "follow" });
  }
  return out;
}
