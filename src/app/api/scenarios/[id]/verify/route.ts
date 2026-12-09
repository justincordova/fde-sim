import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { ApiError } from "@/lib/api-error";
import { listScenarioIds, recordVerified, scenarioStatus } from "@/lib/scenarios/store";

/**
 * A person marks a reviewed scenario verified. The browser sends the content hash it showed,
 * so a stale click can't verify files that changed after the review.
 */
export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { hash } = await readJsonBody(request, z.object({ hash: z.string() }));
  if (!(await listScenarioIds()).includes(id)) throw new ApiError(404, "Scenario not found");
  const status = await scenarioStatus(id);
  if (status.seed !== "not-seed")
    throw new ApiError(409, "Seed scenarios are verified by the seed manifest");
  if (status.validation?.result !== "passed") {
    throw new ApiError(409, "Only a scenario that passed validation can be marked verified");
  }
  if (status.hash !== hash) {
    throw new ApiError(
      409,
      "This scenario changed since you reviewed it. Reload and review it again."
    );
  }
  await recordVerified(id, status.hash);
  return { ok: true };
});
