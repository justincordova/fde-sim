import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { StartSessionRequestSchema } from "@/lib/sessions/schema";
import { startSession } from "@/lib/sessions/service";
import { findUnfinishedSession, loadPublicSnapshot } from "@/lib/sessions/store";

export const dynamic = "force-dynamic";

/** The unfinished session, if any. Only one can exist at a time. */
export const GET = jsonRoute(async () => {
  const session = await findUnfinishedSession();
  if (!session) return { current: null };
  const scenario = await loadPublicSnapshot(session.id, session.scenarioId).catch(() => null);
  const deadline =
    session.state === "part1"
      ? session.part1.deadline
      : session.state === "part2"
        ? session.part2.deadline
        : session.part2AutoStartAt;
  return {
    current: {
      id: session.id,
      scenarioId: session.scenarioId,
      title: scenario?.title ?? session.scenarioId,
      state: session.state,
      deadline,
      pausedAt: session.pausedAt,
      serverNow: new Date().toISOString(),
    },
  };
});

export const POST = jsonRoute(async (request) => {
  const session = await startSession(await readJsonBody(request, StartSessionRequestSchema));
  return { id: session.id };
});
