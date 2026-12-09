// Shared between the Next.js app and the executor service. Node builtins only,
// erasable TypeScript only, so the executor can run it with type stripping.

export const RUNNER_VERSION = "2";
export const RUNNER_IMAGE = `fde-sim-runner:${RUNNER_VERSION}`;
export const RUNNER_VERSION_LABEL = "fde-sim.runner-version";
export const EXEC_VOLUME = "fde-sim-exec";
export const MIN_DOCKER_ENGINE_MAJOR = 26;

export const RUN_TYPES = ["assistant", "generate", "solution", "part2"] as const;
export type RunType = (typeof RUN_TYPES)[number];

export const SESSION_ID_RE = /^[a-z0-9][a-z0-9-]{0,95}$/;
export const SCENARIO_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const FACT_ID_RE = /^[a-z][a-z0-9_]{0,63}$/;
export const DATA_FILE_RE = /^[a-z0-9][a-z0-9_]{0,63}\.csv$/;

export const TIMEOUT_BOUNDS: Record<RunType, { default: number; min: number; max: number }> = {
  assistant: { default: 10_000, min: 2_000, max: 30_000 },
  part2: { default: 30_000, min: 2_000, max: 120_000 },
  generate: { default: 60_000, min: 5_000, max: 120_000 },
  solution: { default: 60_000, min: 5_000, max: 120_000 },
};

export const LIMITS = {
  maxCodeBytes: 200_000,
  maxStreamBytes: 200_000,
  maxOutputBytes: 20 * 1024 * 1024,
  maxWritableBytes: 50 * 1024 * 1024,
  /** Files and folders a run may create in its writable folders. */
  maxWritableEntries: 1_000,
  maxScenarioDataBytes: 50 * 1024 * 1024,
  maxConcurrentRuns: 4,
  pidsLimit: 128,
  memory: "1g",
  cpus: "1",
  tmpfsSize: "64m",
  runUid: 10001,
  runGid: 10001,
} as const;

/** Runs started from inside a session jump the queue ahead of background validation. */
export function isInSessionRun(type: RunType): boolean {
  return type === "assistant" || type === "part2";
}

export interface RunRequest {
  type: RunType;
  sessionId: string;
  scenarioId: string;
  timeoutMs?: number;
  naiveFactId?: string;
  code?: string;
}

export interface RunOutputFile {
  path: string;
  contentBase64: string;
  size: number;
  mtimeMs: number;
}

export type KillReason = "timeout" | "deadline" | "disk";

export interface RunResult {
  jobId: string;
  exitCode: number | null;
  durationMs: number;
  queuedMs: number;
  killReason: KillReason | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  outputs: RunOutputFile[];
  outputTooLarge: boolean;
}

export interface ExecutorStatus {
  dockerVersion: string | null;
  dockerVersionOk: boolean;
  rootless: boolean;
  runnerImagePresent: boolean;
  runnerVersion: string | null;
  expectedRunnerVersion: string;
  error: string | null;
}

export interface SmokeResult {
  ok: boolean;
  durationMs: number;
  pandasVersion: string | null;
  networkBlocked: boolean;
  error: string | null;
}

/** Error categories the executor reports, so the app can tell infra failures from scenario failures. */
export type ExecutorErrorCode = "bad_request" | "unauthorized" | "scenario" | "infra" | "busy";

export interface ExecutorErrorBody {
  error: string;
  code: ExecutorErrorCode;
}
