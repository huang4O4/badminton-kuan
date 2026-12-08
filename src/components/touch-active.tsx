"use client";
import { useEffect } from "react";

/** iOS Safari applies :active styles only when the page has a touch listener; this one does nothing else. */
export function TouchActive() {
  useEffect(() => {
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    return () => document.removeEventListener("touchstart", noop);
  }, []);
  return null;
}
