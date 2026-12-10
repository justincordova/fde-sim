import { jsonRoute } from "@/lib/api/route";
import { ensureGraded } from "@/lib/grading/service";
import { loadSession, withSessionLock } from "@/lib/sessions/store";
import { publicSession } from "@/lib/sessions/view";

export const dynamic = "force-dynamic";

export const GET = jsonRoute<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const { id } = await params;
  // Stamped under the lock: a change committed after this read gets a later stamp, so the browser
  // never lets this (slower, because of grading) response replace it.
  const { session, readAt } = await withSessionLock(id, async () => ({
    session: await loadSession(id),
    readAt: new Date(),
  }));
  await ensureGraded(session);
  return publicSession(session, readAt);
});
