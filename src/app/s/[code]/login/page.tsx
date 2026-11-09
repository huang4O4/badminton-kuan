import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LoginShell } from "@/components/login-shell";
import { SHARE_CODE_RE } from "@/lib/player-flow";

export const metadata: Metadata = { title: "เข้าสู่ระบบผู้เล่น · ก๊วนจอนนี่", robots: { index: false } };

type P = { params: Promise<{ code: string }> };

/** Player login for one gang: same brand screen as the organizer login; the button starts the player LINE flow. */
export default function PlayerLoginPage({ params }: P) {
  return (
    <Suspense fallback={<LoginShell title="สำหรับผู้เล่น" subtitle="เข้าสู่ระบบเพื่อลงทะเบียนและดูสถิติของคุณ" href="#" footer={null} />}>
      <PlayerLogin params={params} />
    </Suspense>
  );
}

async function PlayerLogin({ params }: P) {
  const { code } = await params;
  if (!SHARE_CODE_RE.test(code)) notFound();
  return (
    <LoginShell
      title="สำหรับผู้เล่น"
      subtitle="เข้าสู่ระบบเพื่อลงทะเบียนและดูสถิติของคุณ"
      href={`/api/auth/line/login?player=${code}`}
      footer={<p style={{ marginTop: 28, fontSize: 13 }}><Link href={`/s/${code}`} style={{ color: "inherit" }}>← กลับไปดูคิว</Link></p>}
    />
  );
}
