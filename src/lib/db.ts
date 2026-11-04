import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import ws from "ws";
import { env } from "./env";

let client: SupabaseClient | null = null;

/** Server-only Supabase client using the service role key (bypasses RLS). Never import from client components. */
export function db(): SupabaseClient {
  if (!client) {
    client = createClient(env.supabaseUrl, env.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      // Node < 22 has no global WebSocket and supabase-js throws at construction without one.
      // v1 never uses Realtime, but the client still builds a RealtimeClient, so hand it `ws`.
      realtime: globalThis.WebSocket ? undefined : { transport: ws as unknown as typeof WebSocket },
    });
  }
  return client;
}

export async function audit(actor: { id: string; display_name: string | null } | null, action: string, target?: string, detail?: unknown) {
  await db().from("audit_logs").insert({
    actor_id: actor?.id ?? null,
    actor_name: actor?.display_name ?? null,
    action,
    target: target ?? null,
    detail: detail ?? null,
  });
}
