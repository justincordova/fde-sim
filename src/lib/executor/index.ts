import "server-only";
import { env } from "@/lib/env";
import { createExecutorClient, type ExecutorClient } from "./client";

export { type ExecutorClient, ExecutorError } from "./client";

const globalForExecutor = globalThis as unknown as { fdeSimExecutor?: ExecutorClient };

export function getExecutor(): ExecutorClient {
  globalForExecutor.fdeSimExecutor ??= createExecutorClient({
    url: env.FDE_SIM_EXECUTOR_URL,
    secretFile: env.FDE_SIM_SECRET_FILE,
    secret: env.FDE_SIM_EXECUTOR_SECRET,
  });
  return globalForExecutor.fdeSimExecutor;
}
