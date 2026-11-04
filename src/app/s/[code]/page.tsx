import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { stateByShareCode } from "@/lib/engine";
import PublicView from "./public-view";

type P = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const st = await stateByShareCode((await params).code);
  return { title: st ? `${st.session.name} · ก๊วนแบด` : "ก๊วนแบด", robots: { index: false } };
}

export default async function SharePage({ params }: P) {
  const { code } = await params;
  const st = await stateByShareCode(code);
  if (!st) notFound();
  const { id: _omit, ...session } = st.session;
  void _omit;
  return <PublicView code={code} initial={{ ...st, session }} />;
}
