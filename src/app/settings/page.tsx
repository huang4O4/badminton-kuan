import { Suspense } from "react";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { BottomNav } from "@/components/ui";

export default function Settings() {
  return (
    <Suspense fallback={<><div className="top"><p>ตั้งค่า</p><h1>บัญชีของฉัน</h1></div><BottomNav active="settings" /></>}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  const user = await requireUser();
  return (
    <>
      <div className="top"><p>ตั้งค่า</p><h1>บัญชีของฉัน</h1></div>
      <div className="wrap">
        <div className="card row" style={{ justifyContent: "flex-start", gap: 12 }}>
          {user.picture_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={user.picture_url} alt="" width={52} height={52} style={{ borderRadius: "50%" }} />
          ) : (
            <div style={{ width: 52, height: 52, borderRadius: "50%", background: "#e3f4ea", display: "grid", placeItems: "center", fontSize: 24 }}>🙂</div>
          )}
          <div>
            <b>{user.display_name ?? "-"}</b>
            <p className="mut">{user.role === "super_admin" ? "Super admin" : "ผู้จัดก๊วน"}</p>
          </div>
        </div>
        <div className="card">
          <b>LINE user ID</b>
          <p className="mut" style={{ wordBreak: "break-all", marginTop: 4 }}>{user.line_user_id}</p>
        </div>
        {user.role === "super_admin" && <Link href="/admin" className="btn ghost" style={{ marginBottom: 12 }}>🛡️ Dashboard ผู้ดูแล</Link>}
        <form action="/api/auth/logout" method="post">
          <button className="btn red">ออกจากระบบ</button>
        </form>
      </div>
      <BottomNav active="settings" />
    </>
  );
}
