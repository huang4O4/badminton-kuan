import Link from "next/link";
import type { Level } from "@/lib/levels";

export function Lv({ level }: { level: Level }) {
  return <span className={`lv ${level}`}>{level}</span>;
}

export function BottomNav({ active, liveHref }: { active: "home" | "live" | "players" | "settings"; liveHref?: string }) {
  const items = [
    { k: "home", href: "/home", icon: "🏠", label: "หน้าหลัก" },
    { k: "live", href: liveHref ?? "/live", icon: "🏸", label: "ก๊วนสด" },
    { k: "players", href: "/players", icon: "👥", label: "ผู้เล่น" },
    { k: "settings", href: "/settings", icon: "⚙️", label: "ตั้งค่า" },
  ];
  return (
    <nav className="nav">
      {items.map((i) => (
        <Link key={i.k} href={i.href} className={active === i.k ? "on" : ""}>
          <b>{i.icon}</b>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_DAY = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

export function thaiDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${TH_DAY[dt.getUTCDay()]} ${d} ${TH_MONTH[m - 1]}`;
}

export function timeRange(start: string | null, end: string | null) {
  const f = (t: string | null) => (t ? t.slice(0, 5) : "");
  if (!start && !end) return "";
  return `${f(start)}${end ? `–${f(end)}` : ""}`;
}

export function StatusPill({ status }: { status: "scheduled" | "live" | "ended" }) {
  if (status === "live") return <span className="pill" style={{ background: "#e04848", color: "#fff" }}>● กำลังเล่น</span>;
  if (status === "ended") return <span className="pill" style={{ background: "#eee", color: "#888" }}>จบแล้ว</span>;
  return <span className="pill">นัดไว้</span>;
}
