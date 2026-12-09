import { jsonRoute } from "@/lib/api/route";
import { dataPreviews } from "@/lib/scenarios/store";
import { loadSession, withSessionLock } from "@/lib/sessions/store";

export const dynamic = "force-dynamic";

/** Rows (up to PREVIEW_ROWS), row count and columns of each file. No search, sort or filter. */
export const GET = jsonRoute<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const { id } = await params;
  const session = await withSessionLock(id, () => loadSession(id));
  return { files: await dataPreviews(session.scenarioId) };
});
