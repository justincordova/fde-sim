import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { generatorJob, startGeneration } from "@/lib/scenarios/generator";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  domain: z.string().trim().max(60).nullable(),
  difficulty: z.enum(["easy", "medium", "hard"]).nullable(),
  theme: z.string().trim().max(500).nullable(),
});

/** The current or last generation job. */
export const GET = jsonRoute(async () => ({ job: generatorJob() }));

export const POST = jsonRoute(async (request) => {
  const body = await readJsonBody(request, BodySchema);
  return {
    job: startGeneration({
      domain: body.domain || null,
      difficulty: body.difficulty,
      theme: body.theme || null,
    }),
  };
});
