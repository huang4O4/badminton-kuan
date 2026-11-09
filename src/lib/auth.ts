import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { env } from "./env";

export const SESSION_COOKIE = "kuan_session";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

export interface Organizer {
  id: string;
  line_user_id: string;
  display_name: string | null;
  picture_url: string | null;
  role: "super_admin" | "organizer";
  status: "active" | "suspended";
}

const key = () => new TextEncoder().encode(env.sessionSecret);

export async function createSessionToken(organizerId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(organizerId)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(key());
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE,
};

/** Current organizer, re-checked against the DB on every request so suspend/delete take effect immediately. */
export async function getCurrentUser(): Promise<Organizer | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  let sub: string | undefined;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (payload.typ === "player") return null; // a player token is never an organizer session
    sub = payload.sub;
  } catch {
    return null;
  }
  if (!sub) return null;
  const { data } = await db()
    .from("organizers")
    .select("id,line_user_id,display_name,picture_url,role,status")
    .eq("id", sub)
    .maybeSingle();
  if (!data || data.status !== "active") return null;
  // super admin is pinned by env: role in DB alone is not trusted
  const isSuper = data.line_user_id === env.superAdminLineId;
  return { ...(data as Organizer), role: isSuper ? "super_admin" : "organizer" };
}

export async function requireUser(): Promise<Organizer> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

export async function requireSuperAdmin(): Promise<Organizer> {
  const u = await requireUser();
  if (u.role !== "super_admin") redirect("/home");
  return u;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** For route handlers: throws HttpError instead of redirecting. */
export async function apiUser(opts?: { superAdmin?: boolean }): Promise<Organizer> {
  const u = await getCurrentUser();
  if (!u) throw new HttpError(401, "กรุณาเข้าสู่ระบบ");
  if (opts?.superAdmin && u.role !== "super_admin") throw new HttpError(403, "ไม่มีสิทธิ์");
  return u;
}

export function handleApiError(e: unknown): Response {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  const msg = e instanceof Error ? e.message : "error";
  if (msg.includes("PLAYER_LIMIT")) return Response.json({ error: "รายชื่อผู้เล่นเต็มแล้ว (สูงสุด 200 คน)" }, { status: 400 });
  return Response.json({ error: "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง" }, { status: 500 });
}

/** Basic CSRF guard for JSON POSTs: require same-origin Origin header when present. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    if (new URL(origin).host !== host) throw new HttpError(403, "bad origin");
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(403, "bad origin");
  }
}
