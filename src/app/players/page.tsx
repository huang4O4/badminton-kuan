import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { BottomNav } from "@/components/ui";
import Roster, { type RosterPlayer } from "./roster";

export default function PlayersPage() {
  return (
    <Suspense fallback={<><div className="top"><p>รายชื่อที่บันทึกไว้</p><h1>ผู้เล่น</h1></div><BottomNav active="players" /></>}>
      <PlayersContent />
    </Suspense>
  );
}

async function PlayersContent() {
  const user = await requireUser();
  const { data } = await db().from("players").select("id,nickname,picture_url,line_user_id,line_name,line_friend").eq("organizer_id", user.id).order("nickname");
  // same Thai alphabetical order the roster keeps after adding a player
  const list = ((data ?? []) as RosterPlayer[]).sort((a, b) => a.nickname.localeCompare(b.nickname, "th"));
  return (
    <>
      <div className="top"><p>รายชื่อที่บันทึกไว้</p><h1>ผู้เล่น ({data?.length ?? 0}/200)</h1></div>
      <Roster initial={list} />
      <BottomNav active="players" />
    </>
  );
}
