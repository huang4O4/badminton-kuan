import "server-only";
import { env } from "@/lib/env";
import { addFriendUrlFor, parseLimit } from "@/lib/line-rules";

export const LINE_TIMEOUT_MS = 4000;

export type PushResult = "sent" | "quota" | "failed";

const API = "https://api.line.me";

export function lineConfigured(): boolean {
  return !!(env.lineMessagingToken && env.lineMessagingSecret && env.lineOaId);
}

export function lineMonthlyLimit(): number {
  return parseLimit(env.lineMonthlyLimitRaw);
}

export function addFriendUrl(): string | null {
  const id = env.lineOaId;
  return lineConfigured() && id ? addFriendUrlFor(id) : null;
}

export function classifyPush(status: number, body: unknown): PushResult {
  if (status >= 200 && status < 300) return "sent";
  const message = String((body as { message?: unknown } | null)?.message ?? "");
  if (status === 429 && /monthly limit/i.test(message)) return "quota";
  return "failed";
}

export async function pushText(to: string, text: string): Promise<PushResult> {
  try {
    const res = await fetch(`${API}/v2/bot/message/push`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.lineMessagingToken ?? ""}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ to, messages: [{ type: "text", text }] }),
      signal: AbortSignal.timeout(LINE_TIMEOUT_MS),
    });
    const body = res.ok ? null : await res.json().catch(() => null);
    const result = classifyPush(res.status, body);
    if (result !== "sent") {
      const message = (body as { message?: unknown } | null)?.message ?? "";
      console.error(`[line] push failed ${res.status} ${String(message)}`);
    }
    return result;
  } catch (e) {
    console.error(`[line] push failed ${e instanceof Error ? e.message : "error"}`);
    return "failed";
  }
}

async function getJson(path: string, token: string | null): Promise<unknown | null> {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token ?? ""}` },
    signal: AbortSignal.timeout(LINE_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

export async function getLineUsage(): Promise<{ limit: number | null; used: number } | null> {
  try {
    const token = env.lineMessagingToken;
    const [quota, consumption] = await Promise.all([
      getJson("/v2/bot/message/quota", token),
      getJson("/v2/bot/message/quota/consumption", token),
    ]);
    const q = quota as { type?: string; value?: unknown } | null;
    const c = consumption as { totalUsage?: unknown } | null;
    if (!q || !c || typeof c.totalUsage !== "number") return null;
    const limit = q.type === "limited" && typeof q.value === "number" ? q.value : null;
    return { limit, used: c.totalUsage };
  } catch {
    return null;
  }
}

export async function getFriendFlag(accessToken: string): Promise<boolean | null> {
  try {
    const body = (await getJson("/friendship/v1/status", accessToken)) as
      | { friendFlag?: unknown }
      | null;
    return body ? body.friendFlag === true : null;
  } catch {
    return null;
  }
}
