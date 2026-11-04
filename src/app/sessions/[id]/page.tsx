import { notFound } from "next/navigation";
import { HttpError, requireUser } from "@/lib/auth";
import { buildState, getOwnedSession } from "@/lib/engine";
import SessionApp from "./session-app";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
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
  const state = await buildState(row);
  return <SessionApp initial={state} />;
}
