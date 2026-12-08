import { z } from "zod/v4";
import { DEFAULT_MODELS, PROVIDERS, type ProviderId, ROLES, type Role } from "@/constants/roles";

// Model names are passed to CLIs as a separate argument, so a leading "-" would read as a flag.
export const ModelNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a model name")
  .max(100)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/[\]-]*$/, "Use letters, numbers, dots, dashes or colons");

export const RoleAssignmentSchema = z.object({
  provider: z.enum(PROVIDERS),
  model: ModelNameSchema,
});
export type RoleAssignment = z.infer<typeof RoleAssignmentSchema>;

export const CONFIG_SCHEMA_VERSION = 1;

export const RoleConfigSchema = z.object({
  schemaVersion: z.literal(CONFIG_SCHEMA_VERSION),
  roles: z.object(
    Object.fromEntries(ROLES.map((r) => [r, RoleAssignmentSchema])) as Record<
      Role,
      typeof RoleAssignmentSchema
    >
  ),
});
export type RoleConfig = z.infer<typeof RoleConfigSchema>;

export function defaultConfigFor(provider: ProviderId): RoleConfig {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    roles: Object.fromEntries(
      ROLES.map((role) => [role, { provider, model: DEFAULT_MODELS[provider][role] }])
    ) as Record<Role, RoleAssignment>,
  };
}
