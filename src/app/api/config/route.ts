import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { RoleConfigSchema } from "@/lib/config/schema";
import { saveRoleConfig } from "@/lib/config/store";
import { ensureRoleConfig } from "@/lib/setup/check";

export const dynamic = "force-dynamic";

export const GET = jsonRoute(async () => ensureRoleConfig());

export const PUT = jsonRoute(async (request) => {
  const config = await readJsonBody(request, RoleConfigSchema);
  await saveRoleConfig(config);
  return { config };
});
