import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand";

/** Brand login screen: logo, title, tagline and one LINE button. Organizer by default; the share page passes player text. */
export function LoginShell({
  notice,
  title = "สำหรับผู้จัดก๊วน",
  subtitle = "เข้าสู่ระบบเพื่อสร้างและจัดการก๊วนของคุณ",
  href = "/api/auth/line/login",
  footer = <p style={{ marginTop: 28, fontSize: 13 }}>ผู้เล่นทั่วไป เปิดลิงก์ที่ผู้จัดแชร์ได้เลย ไม่ต้องล็อกอิน</p>,
}: { notice?: ReactNode; title?: string; subtitle?: string; href?: string; footer?: ReactNode }) {
  return (
    <div style={{ minHeight: "100dvh", background: "#faf8f3", color: "#111", padding: "56px 28px 40px", textAlign: "center" }}>
      <BrandLogo />
      <h1 className="brand" style={{ fontSize: 34, marginTop: 14, fontWeight: 800 }}>ก๊วนจอนนี่</h1>
      <p className="brand" style={{ fontWeight: 600, letterSpacing: 3, fontSize: 13, marginBottom: 28 }}>JONNY&apos;S GANG · BADMINTON CLUB</p>
      <div style={{ background: "#fff", color: "#111", border: "1.5px solid #d1d5db", borderRadius: 6, boxShadow: "0 2px 8px rgba(0,0,0,.08)", padding: 24, textAlign: "left" }}>
        {notice}
        <p style={{ fontWeight: 700, marginBottom: 6 }}>{title}</p>
        <p className="mut" style={{ marginBottom: 18 }}>{subtitle}</p>
        <a className="btn line" href={href}>💬&nbsp; เข้าสู่ระบบด้วย LINE</a>
      </div>
      {footer}
    </div>
  );
}
