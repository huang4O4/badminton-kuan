"use client";
import { useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/brand";

const HOLD_MS = 3000;
const FADE_MS = 400;

/** Logo splash for the public share view: shown once per tab session per share code. */
export default function Splash({ code }: { code: string }) {
  // Same markup on SSR and first client render; decide visibility in useEffect.
  const [phase, setPhase] = useState<"show" | "fade" | "gone">("show");
  // Read "seen" once per mount: React StrictMode runs effects twice in dev, and the 2nd run would otherwise see the
  // flag the 1st run just wrote and hide the splash immediately.
  const seenRef = useRef<boolean | null>(null);
  useEffect(() => {
    const key = `splash:${code}`;
    if (seenRef.current === null) {
      seenRef.current = false;
      try { seenRef.current = sessionStorage.getItem(key) === "1"; sessionStorage.setItem(key, "1"); } catch {}
    }
    const seen = seenRef.current;
    const t1 = setTimeout(() => setPhase(seen ? "gone" : "fade"), seen ? 0 : HOLD_MS);
    const t2 = setTimeout(() => setPhase("gone"), seen ? 0 : HOLD_MS + FADE_MS);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [code]);
  if (phase === "gone") return null;
  return (
    <div className={`splash${phase === "fade" ? " out" : ""}`} role="status" aria-live="polite" aria-label="กำลังโหลด">
      <BrandLogo size={200} />
      <h1 className="brand" style={{ fontSize: 34, marginTop: 14, fontWeight: 800 }}>ก๊วนจอนนี่</h1>
      <p className="brand" style={{ fontWeight: 600, letterSpacing: 3, fontSize: 13 }}>JONNY&apos;S GANG · BADMINTON CLUB</p>
      <div className="splash-dots" aria-hidden="true"><span /><span /><span /></div>
      <p style={{ fontSize: 14 }}>กำลังโหลดคิว…</p>
    </div>
  );
}
