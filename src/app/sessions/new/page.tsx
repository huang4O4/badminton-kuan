import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import NewSessionForm from "./form";

export default function NewSession() {
  return (
    <Suspense fallback={<div className="top"><h1>สร้างก๊วนใหม่</h1></div>}>
      <NewSessionContent />
    </Suspense>
  );
}

async function NewSessionContent() {
  await requireUser();
  return <NewSessionForm />;
}
