import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginShell } from "@/components/login-shell";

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

async function LoginGate({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getCurrentUser()) redirect("/home");
  const { error } = await searchParams;
  if (!error) return null;
  return <div className="err">{ERRORS[error] ?? "เข้าสู่ระบบไม่สำเร็จ"}</div>;
}
