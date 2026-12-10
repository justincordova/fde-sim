import "server-only";
import path from "node:path";
import { env } from "@/lib/env";
import { readJsonIfExists, writeJsonAtomic } from "@/lib/fs/atomic";
import { type RoleConfig, RoleConfigSchema } from "./schema";

export function configPath(): string {
  return path.join(env.FDE_SIM_DATA_DIR, "config.json");
}

export class ConfigError extends Error {}

export const NO_PROVIDER_MESSAGE =
  "No AI provider is configured yet. Open Settings to set one up, or turn on Demo mode there to try it without one.";

/** Null when there's no config yet (first run). Throws ConfigError when the file is invalid. */
export async function loadRoleConfig(): Promise<RoleConfig | null> {
  const raw = await readJsonIfExists(configPath());
  if (raw === null) return null;
  const parsed = RoleConfigSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ConfigError(
      `data/config.json is invalid: ${parsed.error.issues[0]?.message ?? "unknown"}`
    );
  }
  return parsed.data;
}

export async function saveRoleConfig(config: RoleConfig): Promise<void> {
  await writeJsonAtomic(configPath(), RoleConfigSchema.parse(config));
}
