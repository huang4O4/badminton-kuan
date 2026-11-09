import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { stateByShareCode, viewerFor } from "@/lib/engine";
import { getPlayerAccount } from "@/lib/player-auth";
import PublicView from "./public-view";

type P = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const st = await stateByShareCode((await params).code);
  return { title: st ? `${st.session.name} · ก๊วนจอนนี่` : "ก๊วนจอนนี่", robots: { index: false } };
}

export default function SharePage({ params }: P) {
  return (
    <Suspense fallback={<div className="top"><h1>ก๊วนจอนนี่</h1></div>}>
      <ShareContent params={params} />
    </Suspense>
  );
}

async function ShareContent({ params }: P) {
  const { code } = await params;
  const st = await stateByShareCode(code);
  if (!st) notFound();
  const viewer = await viewerFor(code, await getPlayerAccount(), await getCurrentUser());
  const { id: _omit, ...session } = st.session;
  void _omit;
  return <PublicView code={code} initial={{ ...st, session }} viewer={viewer} />;
}
