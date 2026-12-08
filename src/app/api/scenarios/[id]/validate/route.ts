import { jsonRoute } from "@/lib/api/route";
import { ApiError } from "@/lib/api-error";
import { enqueueValidation, queueProgress } from "@/lib/scenarios/queue";
import { listScenarioIds } from "@/lib/scenarios/store";

/** Re-validate: strict mode for seeds and verified scenarios, rebuild mode for the rest. */
export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const { id } = await params;
  if (!(await listScenarioIds()).includes(id)) throw new ApiError(404, "Scenario not found");
  enqueueValidation(id);
  return { validation: queueProgress() };
});
