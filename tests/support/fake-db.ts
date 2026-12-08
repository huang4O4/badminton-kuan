/**
 * Shared in-memory stand-in for the Supabase client, modeled on tests/real-courts.test.ts. Supports the query
 * builder calls the app uses (select / insert / update / upsert / delete, eq / neq / in, order / limit,
 * single / maybeSingle) and `rpc` via handlers passed in `opts.rpc`.
 *
 * upsert(rows, { onConflict, ignoreDuplicates: true }) inserts only rows whose conflict key is new, and a following
 * .select() returns ONLY the inserted rows (PostgREST "resolution=ignore-duplicates" + "return=representation").
 * Writes return `data: null` unless .select() is chained, as PostgREST does.
 *
 * Set `fake.failTable = "name"` to make every query on that table resolve { data: null, error: { message } }.
 * Set `fake.failIf = (table, eqs) => boolean` to fail only the queries it matches (`eqs` = the .eq() filters).
 * `fake.reset(tables)` reseeds every table and clears the recorded rpc calls (for beforeEach).
 *
 * Wire it with: vi.mock("../src/lib/db", () => ({ db: () => fake.client, audit: vi.fn() }))
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Row = Record<string, any>;
type Result = { data: any; error: { message: string; code?: string } | null };
type Op =
  | { kind: "select" }
  | { kind: "update"; patch: Row }
  | { kind: "delete" }
  | { kind: "insert"; rows: Row[] }
  | { kind: "upsert"; rows: Row[]; onConflict?: string; ignoreDuplicates?: boolean };

export function createFakeDb(opts?: { tables?: Record<string, Row[]>; rpc?: Record<string, (args: any) => unknown> }) {
  let tables: Record<string, Row[]> = {};
  let calls: Record<string, any[]> = {};
  const rows = (t: string): Row[] => (tables[t] ??= []);
  const seed = (src?: Record<string, Row[]>) => {
    tables = {};
    for (const [t, rs] of Object.entries(src ?? {})) tables[t] = rs.map((r) => ({ ...r }));
  };
  seed(opts?.tables);

  function query(table: string) {
    const filters: ((r: Row) => boolean)[] = [];
    const eqs: Row = {};
    let op: Op = { kind: "select" };
    let cols: string | null = null;
    let one: "single" | "maybe" | null = null;

    const embed = (r: Row): Row => {
      const out = { ...r };
      if (!cols) return out;
      // embedded rows are copies, as PostgREST returns them (a later update must not change what was read)
      if (cols.includes("match_players(")) out.match_players = rows("match_players").filter((x) => x.match_id === r.id).map((x) => ({ ...x }));
      if (cols.includes("queue_team_players(")) out.queue_team_players = rows("queue_team_players").filter((x) => x.team_id === r.id).map((x) => ({ ...x }));
      if (cols.includes("players(") && table === "session_players") {
        const p = rows("players").find((x) => x.id === r.player_id);
        out.players = p ? { ...p } : null;
      }
      return out;
    };

    const run = (): Result => {
      if (fake.failTable === table || fake.failIf?.(table, eqs)) return { data: null, error: { message: "fake db error" } };
      let out: Row[];
      if (op.kind === "insert") {
        out = op.rows.map((r) => ({ ...r }));
        rows(table).push(...out);
      } else if (op.kind === "upsert") {
        const keys = (op.onConflict ?? "id").split(",").map((k) => k.trim());
        out = [];
        for (const r of op.rows) {
          const existing = rows(table).find((x) => keys.every((k) => x[k] === r[k]));
          if (!existing) {
            const added = { ...r };
            rows(table).push(added);
            out.push(added);
          } else if (!op.ignoreDuplicates) {
            Object.assign(existing, r);
            out.push(existing);
          }
        }
      } else {
        out = rows(table).filter((r) => filters.every((f) => f(r)));
        if (op.kind === "update") {
          const patch = op.patch;
          out.forEach((r) => Object.assign(r, patch));
        }
        if (op.kind === "delete") tables[table] = rows(table).filter((r) => !out.includes(r));
      }
      if (op.kind !== "select" && cols === null) return { data: null, error: null };
      out = out.map(embed);
      if (one) {
        if (out.length) return { data: out[0], error: null };
        return one === "single" ? { data: null, error: { message: "no rows" } } : { data: null, error: null };
      }
      return { data: out, error: null };
    };

    const q = {
      select: (c?: string) => ((cols = c ?? "*"), q),
      insert: (r: Row | Row[]) => ((op = { kind: "insert", rows: Array.isArray(r) ? r : [r] }), q),
      upsert: (r: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) => (
        (op = { kind: "upsert", rows: Array.isArray(r) ? r : [r], onConflict: o?.onConflict, ignoreDuplicates: o?.ignoreDuplicates }), q
      ),
      update: (patch: Row) => ((op = { kind: "update", patch }), q),
      delete: () => ((op = { kind: "delete" }), q),
      eq: (k: string, v: unknown) => ((eqs[k] = v), filters.push((r) => r[k] === v), q),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      order: () => q,
      limit: () => q,
      single: () => ((one = "single"), q),
      maybeSingle: () => ((one = "maybe"), q),
      then: (res: (v: Result) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej),
    };
    return q;
  }

  const rpc = async (name: string, args: any = {}): Promise<Result> => {
    (calls[name] ??= []).push(args);
    const h = opts?.rpc?.[name];
    if (!h) return { data: null, error: null };
    return { data: (await h(args)) ?? null, error: null };
  };

  const fake = {
    failTable: null as string | null,
    failIf: null as ((table: string, eqs: Row) => boolean) | null,
    client: { from: query, rpc },
    rows,
    rpcCalls: (name: string): any[] => calls[name] ?? [],
    reset(src?: Record<string, Row[]>) {
      seed(src);
      calls = {};
      fake.failTable = null;
      fake.failIf = null;
    },
  };
  return fake;
}
