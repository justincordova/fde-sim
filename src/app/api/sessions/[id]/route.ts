import { jsonRoute } from "@/lib/api/route";
import { ensureGraded } from "@/lib/grading/service";
import { loadSession, withSessionLock } from "@/lib/sessions/store";
import { publicSession } from "@/lib/sessions/view";

export const dynamic = "force-dynamic";

export const GET = jsonRoute<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const { id } = await params;
  const session = await withSessionLock(id, () => loadSession(id));
  await ensureGraded(session);
  return publicSession(session);
});
