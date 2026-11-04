import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

const ERRORS: Record<string, string> = {
  not_allowed: "บัญชี LINE นี้ยังไม่ได้รับสิทธิ์เป็นผู้จัดก๊วน ส่งคำขอให้ผู้ดูแลแล้ว รอการอนุมัติ",
  suspended: "บัญชีนี้ถูกระงับการใช้งานชั่วคราว ติดต่อผู้ดูแล",
  state: "การเข้าสู่ระบบหมดเวลา ลองใหม่อีกครั้ง",
  token: "เข้าสู่ระบบกับ LINE ไม่สำเร็จ ลองใหม่อีกครั้ง",
  verify: "ตรวจสอบบัญชี LINE ไม่สำเร็จ ลองใหม่อีกครั้ง",
  db: "ระบบขัดข้อง ลองใหม่อีกครั้ง",
};

export default function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  return (
    <LoginShell
      notice={
        <Suspense fallback={null}>
          <LoginGate searchParams={searchParams} />
        </Suspense>
      }
    />
  );
}

function LoginShell({ notice }: { notice?: ReactNode }) {
  return (
    <div style={{ minHeight: "100dvh", background: "#faf8f3", color: "#111", padding: "56px 28px 40px", textAlign: "center" }}>
      <img src="/logo.jpg" alt="ก๊วนจอนนี่ Jonny's Gang Badminton Club" width={230} height={230} style={{ width: 230, height: 230, objectFit: "cover", borderRadius: "50%", border: "3px solid #111", boxShadow: "6px 6px 0 #c9a227", background: "#fff", margin: "0 auto", display: "block" }} />
      <h1 className="brand" style={{ fontSize: 34, marginTop: 14, fontWeight: 800 }}>ก๊วนจอนนี่</h1>
      <p className="brand" style={{ fontWeight: 600, letterSpacing: 3, fontSize: 13 }}>JONNY&apos;S GANG · BADMINTON CLUB</p>
      <p style={{ margin: "8px 0 28px" }}>สุ่มคู่ตีแบดให้สมดุล จัดคิวอัตโนมัติ</p>
      <div style={{ background: "#fff", color: "#111", border: "2px solid #111", borderRadius: 6, boxShadow: "5px 5px 0 #111", padding: 24, textAlign: "left" }}>
        {notice}
        <p style={{ fontWeight: 700, marginBottom: 6 }}>สำหรับผู้จัดก๊วน</p>
        <p className="mut" style={{ marginBottom: 18 }}>เข้าสู่ระบบเพื่อสร้างและจัดการก๊วนของคุณ</p>
        <a className="btn line" href="/api/auth/line/login">💬&nbsp; เข้าสู่ระบบด้วย LINE</a>
      </div>
      <p style={{ marginTop: 28, fontSize: 13 }}>ผู้เล่นทั่วไป เปิดลิงก์ที่ผู้จัดแชร์ได้เลย ไม่ต้องล็อกอิน</p>
    </div>
  );
}

async function LoginGate({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getCurrentUser()) redirect("/home");
  const { error } = await searchParams;
  if (!error) return null;
  return <div className="err">{ERRORS[error] ?? "เข้าสู่ระบบไม่สำเร็จ"}</div>;
}
