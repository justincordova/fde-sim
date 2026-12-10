import "server-only";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ROLES, type Role } from "@/constants/roles";
import { CONFIG_SCHEMA_VERSION, type RoleAssignment, type RoleConfig } from "@/lib/config/schema";
import { env } from "@/lib/env";

/**
 * Demo mode routes every AI call to canned replies (`src/lib/providers/demo.ts`), so the UI can be
 * tried without signing in. It's switched in Settings (a marker file under data/state) or forced on
 * with FDE_SIM_DEMO=1.
 */
function markerPath() {
  return path.join(/*turbopackIgnore: true*/ env.FDE_SIM_DATA_DIR, "state", "demo-mode");
}

export function demoForcedByEnv(): boolean {
  return env.FDE_SIM_DEMO;
}

export function isDemoMode(): boolean {
  return demoForcedByEnv() || existsSync(markerPath());
}

export async function setDemoMode(enabled: boolean): Promise<void> {
  if (enabled) {
    await mkdir(path.dirname(markerPath()), { recursive: true });
    await writeFile(markerPath(), "on\n");
  } else {
    await rm(markerPath(), { force: true });
  }
}

/** The role config a session records in demo mode, so its report says the AI was a demo. */
export function demoRoleConfig(): RoleConfig {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    roles: Object.fromEntries(
      ROLES.map((role) => [role, { provider: "claude-cli", model: "demo" }])
    ) as Record<Role, RoleAssignment>,
  };
}
