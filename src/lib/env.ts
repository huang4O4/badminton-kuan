import "server-only";

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name}`);
  return v;
}

/** Optional env var: trimmed; unset or empty -> null. Never throws. */
export function opt(name: string): string | null {
  const v = process.env[name]?.trim();
  return v ? v : null;
}

export const env = {
  get lineMessagingToken() { return opt("LINE_MESSAGING_TOKEN"); },
  get lineMessagingSecret() { return opt("LINE_MESSAGING_SECRET"); },
  get lineOaId() { return opt("LINE_OA_ID"); },
  get lineMonthlyLimitRaw() { return opt("LINE_MONTHLY_LIMIT"); },
  get supabaseUrl() { return req("SUPABASE_URL"); },
  get serviceRoleKey() { return req("SUPABASE_SERVICE_ROLE_KEY"); },
  get lineChannelId() { return req("LINE_CHANNEL_ID"); },
  get lineChannelSecret() { return req("LINE_CHANNEL_SECRET"); },
  get siteUrl() { return req("NEXT_PUBLIC_SITE_URL").replace(/\/$/, ""); },
  get sessionSecret() { return req("SESSION_SECRET"); },
  get superAdminLineId() { return req("SUPER_ADMIN_LINE_ID"); },
};
