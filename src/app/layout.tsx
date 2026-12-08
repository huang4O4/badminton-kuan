import type { Metadata, Viewport } from "next";
import { Kanit, Sarabun } from "next/font/google";
import "./globals.css";
import { TouchActive } from "@/components/touch-active";

const kanit = Kanit({ subsets: ["thai", "latin"], weight: ["400", "600", "700", "800"], variable: "--font-kanit" });
const sarabun = Sarabun({ subsets: ["thai", "latin"], weight: ["400", "700"], variable: "--font-sarabun" });

export const metadata: Metadata = {
  title: "ก๊วนจอนนี่ · JONNY'S GANG",
  description: "ก๊วนจอนนี่ JONNY'S GANG · BADMINTON CLUB — สุ่มคู่ตีแบดให้สมดุล จัดคิวอัตโนมัติ",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f766e",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th" className={`${kanit.variable} ${sarabun.variable}`}>
      <body>
        <TouchActive />
        <div className="app">{children}</div>
      </body>
    </html>
  );
}
