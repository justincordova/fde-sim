import { jsonRoute } from "@/lib/api/route";
import { ApiError } from "@/lib/api-error";
import { listScenarioIds, recordVerified, scenarioStatus } from "@/lib/scenarios/store";

/** A person marks a reviewed scenario verified. Recorded in app state against the current hash. */
export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const { id } = await params;
  if (!(await listScenarioIds()).includes(id)) throw new ApiError(404, "Scenario not found");
  const status = await scenarioStatus(id);
  if (status.seed !== "not-seed")
    throw new ApiError(409, "Seed scenarios are verified by the seed manifest");
  if (status.validation?.result !== "passed") {
    throw new ApiError(409, "Only a scenario that passed validation can be marked verified");
  }
  await recordVerified(id, status.hash);
  return { ok: true };
});
