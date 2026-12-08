# Multi-team waiting queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one player sit in several waiting teams (ทีมถัดไป) at once, including players on a รอเริ่ม court, so the organizer can line up several rounds ahead.

**Architecture:** Relax the DB rule (PK moves from `(session_id, player_id)` to `(team_id, player_id)`). Claiming a team onto a court removes only that team. The engine and UI switch from a single `queuedTeam` to a list `queuedTeams`. The existing ready/skip logic (`teamIsReady` / `pickNext`) already gives "skip but keep the place" for a team whose member is still busy.

**Tech Stack:** Next 16.4.5 (read `node_modules/next/dist/docs/` before touching Next APIs), React 19, TypeScript strict, Supabase Postgres (plpgsql), vitest 4, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-08-multi-team-queue-design.md`

## Global Constraints

- All UI text is Thai.
- One team is still exactly 4 distinct players (A 2, B 2); `BAD_TEAMS` stays.
- Resting or leaving removes the player from **every** team; a team left empty is deleted.
- Players in any team are still never taken by the auto-pick fallback or used to top up another team (`queuedIds` semantics unchanged).
- `claim_court` and `can_line_up` are **not** changed: a court can still only take players who are not already on a รอเริ่ม court.
- Deploy order: the user runs the migration on Supabase first, then deploys the code. (Old code against the new DB is safe: it still checks for other teams in the app.)
- Do not commit until the user approves; when committing, use the `commit-message` skill.

## Review Focus

1. Player X is in two ready teams and two courts are free at once: X must go on only one court; the second team is skipped. (Task 2 test for the in-memory loop; Task 1 `claim_queue_team` readiness re-check for two overlapping `fillCourts` runs, e.g. two games ending together with auto_start on)
6. A team member who is on a started court 1 *and* a รอเริ่ม court 3 is shown as waiting for court 3 (not court 1), because finishing court 1 does not free them. (Task 2 test + Task 3 `buildState`)
2. A player who is both in a started game and on a รอเริ่ม court must appear only once in the picker. (Task 2 test)
3. A player in teams #1 and #3 rests: both teams lose them; a team left empty is deleted. (Task 3 test)
4. Team #1 is claimed: team #3, which shares a player with it, keeps all 4 members and its place in the queue. (Task 2 test for the in-memory path; Task 1 SQL for the DB path)
5. Editing team #2 with ✎: its current members and people from other teams are all selectable, and saving does not hit "มีคนที่อยู่ในทีมรออื่นแล้ว". (Task 3 manual check)

---

### Task 1: Migration — relax one-team rule

**Files:**
- Create: `supabase/migrations/20261208000016_multi_team_queue.sql`

**Interfaces:**
- Produces: `public.can_queue(p_session uuid, p_player uuid) returns boolean` (service_role only). `set_queue_team` and `claim_queue_team` keep their existing signatures.

- [ ] **Step 1: Write the migration**
  - Header comment: one player may sit in several waiting teams; claiming takes only that team off the queue.
  - `alter table public.queue_team_players drop constraint if exists queue_team_players_pkey;` then `add primary key (team_id, player_id);` then `create index if not exists queue_team_players_sp_idx on public.queue_team_players(session_id, player_id);`. Keep the FK to `session_players` (cascade).
  - `can_queue`: `select exists (select 1 from session_players where session_id = p_session and player_id = p_player and status in ('waiting','playing'))`. Use `language sql stable security invoker set search_path = public`. Revoke from public/anon/authenticated and grant to service_role, the same way as the other functions.
  - `create or replace function public.set_queue_team(...)`: copy the body from `20261106000006_team_queue.sql:56-92` with two changes. Replace `can_line_up` with `can_queue`. Delete the `if exists (select 1 from queue_team_players ... team_id is distinct from p_team)` block.
  - `create or replace function public.claim_queue_team(...)`:
    1. Lock the session row first: `perform 1 from sessions where id = p_session for update;`.
    2. When `p_team` is not null, return null unless every member of `p_team` who is in `p_team_a || p_team_b` has `session_players.status = 'waiting'`. This closes the race where two overlapping `fillCourts` runs both see X free and claim two teams containing X. The engine already treats null as a conflict and re-reads.
    3. Call `claim_court`.
    4. Then run `delete from queue_teams t where t.session_id = p_session and (t.id = p_team or not exists (select 1 from queue_team_players p where p.team_id = t.id));`. Keep the empty-team cleanup, which never touches a team with members.
    5. Remove only the cross-team `delete from queue_team_players where ... player_id = any(...)`.
  - Optional: `drop index if exists queue_team_players_team_idx;` (redundant: the new PK starts with `team_id`).
  - Header note: there is no rollback. Once shared rows exist, the old PK cannot be re-added.
  - Re-issue revoke/grant for both functions as in the original.

- [ ] **Step 2: Review the SQL against the spec**
  Check:
  - no `can_line_up` left in `set_queue_team`;
  - `claim_queue_team` deletes no member of any other team and re-checks that the team is ready after taking the lock;
  - the migration is idempotent where possible (`if exists` / `if not exists`).
  There is no SQL test harness in the repo. The user applies the migration manually.

- [ ] **Step 3: Commit (only once the user approves)**

---

### Task 2: Pure helpers — picker, reservable check, claim pruning

**Files:**
- Modify: `src/lib/reservations.ts` (`canReserve`, `reservableGroups`)
- Modify: `src/lib/team-queue.ts` (add `withoutClaimed`)
- Test: `tests/reserve-playing.test.ts`, `tests/team-queue.test.ts`

**Interfaces:**
- Produces:
  - `canReserve(p: { status: string }): boolean`: true for `"waiting"` or `"playing"`. The `live` parameter is removed.
  - `reservableGroups<T extends { playerId: string; status: string }>(queue: T[], courts: { label: number; match: null | { started: boolean; teamA: T[]; teamB: T[] } }[]): { label: string; players: T[] }[]`. The `teamId` parameter is removed. Groups, in order:
    1. `"รอคิว"`: waiting players.
    2. `"กำลังเล่นคอร์ท {label}"`: one group per started court.
    3. `"รอเริ่มคอร์ท {label}"`: one group per รอเริ่ม court.
    Each player appears once (first group wins). Empty groups are dropped, except "รอคิว", which is always first as today.
  - `withoutClaimed(teams: QueueTeam[], teamId: string | null): QueueTeam[]`: drops only the claimed team. Others are returned unchanged.
  - `busyCourtOf(live: LiveRow[]): Map<string, number>` in `reservations.ts`: player → the court that frees them. That is the รอเริ่ม court when they are on one, else the started court.

- [ ] **Step 1: Write failing tests**
  In `tests/reserve-playing.test.ts`, replace the two one-team tests:
  ```ts
  it("anyone waiting or on a court (started or รอเริ่ม) can be put in a waiting team", () => {
    expect(canReserve({ status: "waiting" })).toBe(true);
    expect(canReserve({ status: "playing" })).toBe(true);
    expect(canReserve({ status: "resting" })).toBe(false);
    expect(canReserve({ status: "left" })).toBe(false);
  });
  it("the picker lists the queue, started courts, then รอเริ่ม courts; people already in teams included, each once", () => {
    const sp = (id: string, status: string) => ({ playerId: id, status });
    const queue = [sp("a", "waiting"), sp("b", "waiting")];
    const courts = [
      { label: 2, match: { started: true, teamA: [sp("x", "playing"), sp("y", "playing")], teamB: [sp("z", "playing"), sp("w", "playing")] } },
      { label: 3, match: { started: false, teamA: [sp("k", "playing"), sp("x", "playing")], teamB: [sp("l", "playing")] } },
      { label: 1, match: null },
    ];
    const g = reservableGroups(queue, courts);
    expect(g.map((x) => x.label)).toEqual(["รอคิว", "กำลังเล่นคอร์ท 2", "รอเริ่มคอร์ท 3"]);
    expect(g[0].players.map((p) => p.playerId)).toEqual(["a", "b"]);
    expect(g[1].players.map((p) => p.playerId)).toEqual(["x", "y", "z", "w"]);
    expect(g[2].players.map((p) => p.playerId)).toEqual(["k", "l"]);
  });
  ```
  Also in `tests/reserve-playing.test.ts`:
  ```ts
  it("a player on a started court and a รอเริ่ม court is freed by the รอเริ่ม court", () => {
    const both: LiveRow[] = [...live, { id: "m4", court_no: 4, started: false, match_players: [{ player_id: "x" }] }];
    const c = busyCourtOf(both);
    expect(c.get("x")).toBe(4);
    expect(c.get("y")).toBe(2);
    expect(c.get("k")).toBe(3);
  });
  ```
  In `tests/team-queue.test.ts`, add:
  ```ts
  it("claiming a team leaves other teams that share a player intact", () => {
    const a: QueueTeam = { id: "a", teamA: ["o", "r"], teamB: ["t", "j"] };
    const c: QueueTeam = { id: "c", teamA: ["o", "e"], teamB: ["f", "g"] };
    expect(withoutClaimed([a, t1, c], "a")).toEqual([t1, c]);
    expect(withoutClaimed([a, c], null)).toEqual([a, c]);
  });
  it("a player in two ready teams goes on only one court; the other team waits", () => {
    const a: QueueTeam = { id: "a", teamA: ["o", "r"], teamB: ["t", "j"] };
    const c: QueueTeam = { id: "c", teamA: ["o", "e"], teamB: ["f", "g"] };
    const pool = players.map((p) => ({ ...p }));
    const first = pickNext(pool, [a, c], none, rng)!;
    expect(first.teamId).toBe("a");
    for (const id of [...first.split.teamA, ...first.split.teamB]) pool.find((p) => p.playerId === id)!.status = "playing";
    const rest = withoutClaimed([a, c], "a");
    expect(teamIsReady(rest[0], pool)).toBe(false);
    expect(pickNext(pool, rest, none, rng)?.teamId ?? null).not.toBe("c");
  });
  ```

- [ ] **Step 2: Run and see them fail**
  Run: `pnpm vitest run tests/reserve-playing.test.ts tests/team-queue.test.ts`
  Expected: FAIL (wrong `canReserve` arity / `withoutClaimed` not exported / old picker groups).

- [ ] **Step 3: Implement**
  - Change `canReserve` and `reservableGroups` to the signatures above, and update their doc comments.
  - Add `withoutClaimed` to `team-queue.ts`.
  - Add `busyCourtOf` to `reservations.ts`.
  - Update the doc comment at the top of `reservations.ts`, because a player may now be in several waiting teams.

- [ ] **Step 4: Run and see them pass**
  Run: `pnpm vitest run tests/reserve-playing.test.ts tests/team-queue.test.ts`
  Expected: PASS. (`pnpm test` will fail to type-check `engine.ts` / `session-app.tsx` callers only via tsc, not vitest. That is fixed in Task 3.)

- [ ] **Step 5: Commit (only once the user approves)**

---

### Task 3: Engine, types and UI use several teams per player

**Files:**
- Modify: `src/lib/types.ts:23-24`
- Modify: `src/lib/engine.ts`:
  - `:62` `loadPlayers` default
  - `:132-136` `buildState`
  - `:252-292` `fillCourts`
  - `:392-409` `saveTeam`
  - `:452` swap
- Modify: `src/app/sessions/[id]/session-app.tsx`: `:134`, `:501`, `:521`, `:530-545` picker rows, `:562-563`
- Modify: `src/components/court.tsx:192`
- Modify: `tests/court-flow.test.ts:66` fixture (`queuedTeams: []`)
- Test: `tests/ready.test.ts` (or the engine in-memory harness from `tests/self-join-engine.test.ts`) for rest in two teams

**Interfaces:**
- Consumes: from Task 2, `canReserve(p)`, `reservableGroups(queue, courts)`, `withoutClaimed(teams, teamId)`. From Task 1, the DB functions.
- Produces: `SessionPlayerView.queuedTeams: string[]`, the ids of the waiting teams this player is in, in queue order. This replaces `queuedTeam`.

- [ ] **Step 1: Write the failing test for rest in two teams**
  Use the in-memory Supabase stand-in from `tests/self-join-engine.test.ts`: add a `describe` in that file. The mock needs three things first, or the test crashes in the mock itself:
  - add `limit: () => q` to the query builder, because `dropReservation` calls `.limit(1)`;
  - import `setResting` from the engine;
  - seed **both** the flat `queue_team_players` table, which `dropReservation` reads and deletes from, and an embedded `queue_team_players` array on each `queue_teams` row, which `loadTeams` reads, because the mock does no joins.
  - Seed: a live session; player X in `queue_teams` rows T1 and T3, each with 4 `queue_team_players` rows, where X is in both; and a team T2 whose only member is X.
  - Call the engine's rest action for X: `setResting`, via the same entry point other tests use.
  - Assert:
    - no `queue_team_players` row for X remains;
    - T1 and T3 each still have 3 rows;
    - T2 is deleted.

- [ ] **Step 2: Run it**
  Run: `pnpm vitest run tests/self-join-engine.test.ts`
  Expected: it may already pass, since `dropReservation` loops over all rows. If it does, keep it as a regression test.

- [ ] **Step 3: Implement**
  - **types.ts**: replace `queuedTeam` with `queuedTeams: string[]` and give it a doc comment.
  - **engine.ts `loadPlayers`**: set `queuedTeams: []`.
  - **engine.ts `buildState`**:
    - For each team in order, push `t.id` into `p.queuedTeams`.
    - In the team `busy` list (`~:179`), take `courtNo` from `busyCourtOf(live)` instead of `onCourt`. This lets `next-up.ts` say the right court for someone who is on both a started court and a รอเริ่ม court.
  - **engine.ts `fillCourts`**: replace the in-memory pruning (`teams.filter(...).map(...).filter(...)`) with `teams = withoutClaimed(teams, teamId)`. Keep the `pool` status update, because it is what stops a second team that shares a player.
  - **engine.ts `saveTeam`**:
    - Use `canReserve(p!)`.
    - Change the 400 message to `"เลือกได้เฉพาะคนที่รอคิว หรืออยู่ในคอร์ท"`.
    - Delete the "มีคนที่อยู่ในทีมรออื่นแล้ว" check.
    - `live` is no longer needed here, so remove it from the `Promise.all` if nothing else uses it.
  - **engine.ts swap (`:452`)**: remove `dropReservation(sessionId, inPlayerId)`. A player swapped onto a court keeps their planned teams; those teams are skipped until the player is free. Update the comment at `:92`.
  - **session-app.tsx**:
    - `:134`: `!p.queuedTeams.length`.
    - `:501` is the swap-candidate list in EditSheet, not the queue list. Show `📌 ทีมถัดไป #1, #3 · ` there, built from `p.queuedTeams.map(id => st.teams.find(t => t.id === id)?.no ?? "?").join(", #")`.
    - `:521`: `reservableGroups(st.queue, st.courts)`.
    - ReserveSheet picker rows: list the player's teams **excluding the one being edited** (`team?.id`). If any remain, add `· อยู่ทีม #1, #3` next to `เล่น {gamesPlayed} เกม`.
    - `:562-563`: `p.queuedTeams.length`.
    - Update the sheet hint text: you may pick anyone in the queue or on a court, including people already in another team.
  - **court.tsx:192**: `queue.filter((p) => !p.queuedTeams.length)`.
  - **court-flow.test.ts:66**: `queuedTeams: []`.

- [ ] **Step 4: Verify**
  Run: `pnpm test`. Expected: all pass.
  Run: `pnpm lint`. Expected: no errors.
  Run: `pnpm exec tsc --noEmit`. Expected: no errors.
  Then:
  ```bash
  grep -rn "queuedTeam\b" src tests
  ```
  Expected: no matches.

- [ ] **Step 5: Manual check (needs `.env.local` and the migration applied on a dev Supabase)**
  In `pnpm dev`:
  1. Make teams #1 and #2 that share one player. Both are saved.
  2. The player's badge shows `#1, #2`.
  3. Press จัดคู่: #1 goes on court, and #2 stays with 4 members, shown as skipped with "รอ ... (คอร์ท n)".
  4. Finish the game: #2 goes on next.
  5. Edit #2 with ✎: saving works.
  If the user has no dev DB, report this step as not run.

- [ ] **Step 6: Commit (only once the user approves)**
