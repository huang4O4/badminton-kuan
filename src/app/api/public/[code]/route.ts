import { stateByShareCode } from "@/lib/engine";

type Ctx = { params: Promise<{ code: string }> };

/** Read-only public view of one session, looked up by its share code. */
export async function GET(_req: Request, { params }: Ctx) {
  const { code } = await params;
  const state = await stateByShareCode(code);
  if (!state) return Response.json({ error: "not found" }, { status: 404 });
  // hide internal ids that are not needed for display
  const { id: _omit, ...session } = state.session;
  void _omit;
  return Response.json({ ...state, session }, { headers: { "Cache-Control": "no-store" } });
}
