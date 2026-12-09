import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { startSession } from "@/lib/sessions/service";
import { findUnfinishedSession, loadScenarioSnapshot } from "@/lib/sessions/store";

export const dynamic = "force-dynamic";

const StartSchema = z.object({
  scenarioId: z.string(),
  mode: z.enum(["exam", "practice"]),
  timers: z.object({
    enabled: z.boolean(),
    part1Minutes: z.number().int().min(1).max(240),
    part2Minutes: z.number().int().min(1).max(240),
  }),
  ignoreAiWait: z.boolean(),
  unreliable: z.object({ enabled: z.boolean(), probability: z.number().min(0).max(1) }),
});

/** The unfinished session, if any. Only one can exist at a time. */
export const GET = jsonRoute(async () => {
  const session = await findUnfinishedSession();
  if (!session) return { current: null };
  const scenario = await loadScenarioSnapshot(session.id).catch(() => null);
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
      step: session.step,
      deadline,
      pausedAt: session.pausedAt,
      serverNow: new Date().toISOString(),
    },
  };
});

export const POST = jsonRoute(async (request) => {
  const session = await startSession(await readJsonBody(request, StartSchema));
  return { id: session.id };
});
