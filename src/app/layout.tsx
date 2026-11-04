import type { Metadata, Viewport } from "next";
import { Noto_Sans_Thai } from "next/font/google";
import "./globals.css";

const thai = Noto_Sans_Thai({ subsets: ["thai", "latin"], weight: ["400", "700", "800"], variable: "--font-thai" });

export const metadata: Metadata = {
  title: "ก๊วนแบด",
  description: "สุ่มคู่ตีแบดให้สมดุล จัดคิวอัตโนมัติ",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f7a3d",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th" className={thai.variable}>
      <body>
        <div className="app">{children}</div>
      </body>
    </html>
  );
}
