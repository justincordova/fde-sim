import "server-only";
import { readFile } from "node:fs/promises";
import type {
  ExecutorErrorBody,
  ExecutorErrorCode,
  ExecutorStatus,
  RunRequest,
  RunResult,
  RunType,
  SmokeResult,
} from "../../../shared/runner.ts";

export class ExecutorError extends Error {
  readonly code: ExecutorErrorCode;

  constructor(code: ExecutorErrorCode, message: string) {
    super(message);
    this.name = "ExecutorError";
    this.code = code;
  }

  /** Infrastructure failures (Docker down, stale runner, executor unreachable) are never a scenario's fault. */
  get isInfra(): boolean {
    return this.code === "infra" || this.code === "unauthorized";
  }
}

export interface ExecutorClientOptions {
  url: string;
  secretFile?: string;
  secret?: string;
  fetchImpl?: typeof fetch;
}

/** The shared secret file is preferred: in Compose the executor rotates it on every start. */
export function createExecutorClient(options: ExecutorClientOptions) {
  const doFetch = options.fetchImpl ?? fetch;
  let cachedSecret: string | null = null;

  async function loadSecret(): Promise<string> {
    if (options.secretFile) {
      try {
        return (await readFile(options.secretFile, "utf8")).trim();
      } catch {
        throw new ExecutorError(
          "infra",
          "The executor's secret isn't available yet. Is the executor running?"
        );
      }
    }
    if (options.secret) return options.secret;
    throw new ExecutorError(
      "infra",
      "No executor secret configured. Set FDE_SIM_EXECUTOR_SECRET in .env.local for dev mode."
    );
  }

  async function request<T>(
    method: "GET" | "POST",
    route: string,
    body?: unknown,
    timeoutMs = 300_000
  ): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (cachedSecret === null || attempt > 0) cachedSecret = await loadSecret();
      let response: Response;
      try {
        response = await doFetch(new URL(route, options.url), {
          method,
          headers: {
            authorization: `Bearer ${cachedSecret}`,
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        throw new ExecutorError(
          "infra",
          `Can't reach the executor at ${options.url}. Run \`docker compose up --build\`. (${(error as Error).message})`
        );
      }
      if (response.status === 401 && attempt === 0) continue;
      if (!response.ok) {
        const parsed = (await response.json().catch(() => null)) as ExecutorErrorBody | null;
        throw new ExecutorError(
          parsed?.code ?? "infra",
          parsed?.error ?? `executor returned ${response.status}`
        );
      }
      return (await response.json()) as T;
    }
    throw new ExecutorError("unauthorized", "The executor rejected the shared secret.");
  }

  return {
    status: () => request<ExecutorStatus>("GET", "/status", undefined, 30_000),
    smoke: () => request<SmokeResult>("POST", "/smoke", {}, 60_000),
    run: (req: RunRequest) => request<RunResult>("POST", "/runs", req),
    kill: (sessionId: string, type: RunType) =>
      request<{ killed: number }>("POST", "/kill", { sessionId, type }, 30_000),
  };
}

export type ExecutorClient = ReturnType<typeof createExecutorClient>;
