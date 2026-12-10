import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { demoForcedByEnv, isDemoMode, setDemoMode } from "@/lib/setup/demo-mode";

export const dynamic = "force-dynamic";

const BodySchema = z.object({ enabled: z.boolean() });

const state = () => ({ enabled: isDemoMode(), forcedByEnv: demoForcedByEnv() });

export const GET = jsonRoute(async () => state());

/** Turns demo mode on or off. FDE_SIM_DEMO=1 keeps it on regardless. */
export const PUT = jsonRoute(async (request) => {
  const { enabled } = await readJsonBody(request, BodySchema);
  await setDemoMode(enabled);
  return state();
});
