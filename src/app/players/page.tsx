import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { BottomNav } from "@/components/ui";
import Roster from "./roster";
import type { Level } from "@/lib/levels";

export default function PlayersPage() {
  return (
    <Suspense fallback={<><div className="top"><p>รายชื่อที่บันทึกไว้</p><h1>ผู้เล่น</h1></div><BottomNav active="players" /></>}>
      <PlayersContent />
    </Suspense>
  );
}

async function PlayersContent() {
  const user = await requireUser();
  const { data } = await db().from("players").select("id,nickname,level").eq("organizer_id", user.id).order("nickname");
  return (
    <>
      <div className="top"><p>รายชื่อที่บันทึกไว้</p><h1>ผู้เล่น ({data?.length ?? 0}/200)</h1></div>
      <Roster initial={(data ?? []) as { id: string; nickname: string; level: Level }[]} />
      <BottomNav active="players" />
    </>
  );
}
