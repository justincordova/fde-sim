import "server-only";
import path from "node:path";
import { z } from "zod/v4";

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).optional(),
  FDE_SIM_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  FDE_SIM_EXECUTOR_URL: z.url().default("http://127.0.0.1:3100"),
  FDE_SIM_SECRET_FILE: optionalString,
  FDE_SIM_EXECUTOR_SECRET: optionalString,
  FDE_SIM_DATA_DIR: z.string().default("data"),
  FDE_SIM_SCENARIOS_DIR: z.string().default("scenarios"),
  /** Private, git-ignored scenarios. Defaults to `scenarios.local` next to the scenarios folder. */
  FDE_SIM_LOCAL_SCENARIOS_DIR: optionalString,
  FDE_SIM_UID_SOURCE: optionalString,
  FDE_SIM_RUNTIME_UID: optionalString,
  /** Forces demo mode on: canned AI replies, no sign-in needed. */
  FDE_SIM_DEMO: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true"),
  ANTHROPIC_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  CLAUDE_CODE_OAUTH_TOKEN: optionalString,
});

function parseEnv() {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    process.stderr.write("Invalid environment variables:\n");
    process.stderr.write(`${z.prettifyError(result.error)}\n`);
    process.exit(1);
  }

  const scenariosDir = path.resolve(result.data.FDE_SIM_SCENARIOS_DIR);
  return {
    ...result.data,
    FDE_SIM_DATA_DIR: path.resolve(result.data.FDE_SIM_DATA_DIR),
    FDE_SIM_SCENARIOS_DIR: scenariosDir,
    FDE_SIM_LOCAL_SCENARIOS_DIR: path.resolve(
      /*turbopackIgnore: true*/ result.data.FDE_SIM_LOCAL_SCENARIOS_DIR ??
        path.join(path.dirname(scenariosDir), "scenarios.local")
    ),
  };
}

export const env = parseEnv();
