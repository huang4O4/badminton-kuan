import Link from "next/link";
import { LEVEL_LABEL, type Level } from "@/lib/levels";

export function Lv({ level }: { level: Level }) {
  return <span className={`lv ${level}`} title={level}>{LEVEL_LABEL[level]}</span>;
}

/** LINE profile picture, or the first letter on grey when the player has no LINE account. */
export function Av({ name, src, size = "sm", style }: { name: string; src?: string | null; size?: "sm" | "md" | "lg"; style?: React.CSSProperties }) {
  // eslint-disable-next-line @next/next/no-img-element -- LINE CDN picture, shown as-is (no upload/storage)
  if (src) return <img className={`av ${size}`} src={src} alt="" referrerPolicy="no-referrer" style={style} />;
  return <span className={`av ${size} fb`} aria-hidden style={style}>{Array.from(name.trim())[0] ?? "?"}</span>;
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

/** Deterministic number format (e.g. 1,234.5) so server and client render the same text. */
export function baht(n: number) {
  const [i, f] = (Math.round(n * 100) / 100).toString().split(".");
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (f ? "." + f : "");
}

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
  if (status === "live") return <span className="pill live">● กำลังเล่น</span>;
  if (status === "ended") return <span className="pill done">จบแล้ว</span>;
  return <span className="pill sched">นัดไว้</span>;
}
