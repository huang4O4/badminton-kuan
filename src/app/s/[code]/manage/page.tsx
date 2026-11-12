import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { HttpError } from "@/lib/auth";
import { buildState, helperSession } from "@/lib/engine";
import { getPlayerAccount } from "@/lib/player-auth";
import SessionApp from "../../../sessions/[id]/session-app";

type P = { params: Promise<{ code: string }> };

export const metadata: Metadata = { title: "จัดการคอร์ท · ก๊วนจอนนี่", robots: { index: false } };

/** 🛠 ผู้ช่วย: the organizer's court / queue / team screens, court actions only. Not a helper -> back to the share page. */
export default function ManagePage({ params }: P) {
  return (
    <Suspense fallback={<div className="top"><h1>ก๊วนจอนนี่</h1></div>}>
      <ManageContent params={params} />
    </Suspense>
  );
}

async function ManageContent({ params }: P) {
  const { code } = await params;
  let s;
  try {
    s = await helperSession(code, await getPlayerAccount());
  } catch (e) {
    if (e instanceof HttpError) redirect(`/s/${code}`);
    throw e;
  }
  const st = await buildState(s);
  return <SessionApp initial={{ ...st, session: { ...st.session, id: "" } }} self={null} helperCode={code} />;
}
