import { Suspense } from "react";
import { notFound } from "next/navigation";
import { HttpError, requireUser } from "@/lib/auth";
import { buildState, getOwnedSession, organizerSelf } from "@/lib/engine";
import { lineAdminInfo } from "@/lib/line-notify";
import SessionApp from "./session-app";

export default function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div className="top"><h1>ก๊วน</h1></div>}>
      <SessionContent params={params} />
    </Suspense>
  );
}

async function SessionContent({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  let row;
  try {
    row = await getOwnedSession(user, id);
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const [state, self, lineAdmin] = await Promise.all([buildState(row), organizerSelf(user, row), lineAdminInfo(user, id)]);
  return <SessionApp initial={{ ...state, lineAdmin }} self={self} />;
}
