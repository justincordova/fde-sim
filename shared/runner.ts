// Shared between the Next.js app and the executor service. Node builtins only,
// erasable TypeScript only, so the executor can run it with type stripping.

export const RUNNER_VERSION = "3";
export const RUNNER_IMAGE = `fde-sim-runner:${RUNNER_VERSION}`;
export const RUNNER_VERSION_LABEL = "fde-sim.runner-version";
export const EXEC_VOLUME = "fde-sim-exec";
export const MIN_DOCKER_ENGINE_MAJOR = 26;
/**
 * Native Linux engines before 28 let hosts on the same network segment reach ports published on
 * 127.0.0.1 (moby/moby#45610). Docker Desktop and OrbStack run the engine in a VM, so they aren't.
 */
export const MIN_DOCKER_ENGINE_MAJOR_NATIVE_LINUX = 28;

/** The oldest engine major allowed, from `docker info`'s OperatingSystem and Name. */
export function minDockerEngineMajor(operatingSystem: string, hostName = ""): number {
  // Colima and Rancher Desktop report the VM's distro, so their VM host names identify them.
  return /docker desktop|orbstack/i.test(operatingSystem) ||
    /^(?:colima(?:-[\w-]+)?|lima-[\w-]+)$/i.test(hostName)
    ? MIN_DOCKER_ENGINE_MAJOR
    : MIN_DOCKER_ENGINE_MAJOR_NATIVE_LINUX;
}

export const RUN_TYPES = [
  "assistant",
  "generate",
  "solution",
  "reference",
  "tests",
  "lint",
] as const;
export type RunType = (typeof RUN_TYPES)[number];

export const SESSION_ID_RE = /^[a-z0-9][a-z0-9-]{0,95}$/;
export const SCENARIO_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const FACT_ID_RE = /^[a-z][a-z0-9_]{0,63}$/;
export const DATA_FILE_RE = /^[a-z0-9][a-z0-9_]{0,63}\.csv$/;

export const TIMEOUT_BOUNDS: Record<RunType, { default: number; min: number; max: number }> = {
  assistant: { default: 10_000, min: 2_000, max: 30_000 },
  generate: { default: 60_000, min: 5_000, max: 120_000 },
  solution: { default: 60_000, min: 5_000, max: 120_000 },
  reference: { default: 60_000, min: 5_000, max: 120_000 },
  tests: { default: 30_000, min: 2_000, max: 120_000 },
  lint: { default: 10_000, min: 2_000, max: 30_000 },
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
  return type === "assistant" || type === "tests" || type === "lint";
}

/** Which of a scenario's tool test cases a `tests` run calls. `reference` runs call all of them. */
export const TEST_SUITES = ["sample", "hidden"] as const;
export type TestSuite = (typeof TEST_SUITES)[number];

export interface RunRequest {
  type: RunType;
  sessionId: string;
  scenarioId: string;
  timeoutMs?: number;
  naiveFactId?: string;
  code?: string;
  /** `tests` runs only. */
  suite?: TestSuite;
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

/** Printed by `run_tool.py` (after RESULT_MARKER) for `tests`, `reference` and `lint` runs. */
export const TOOL_RESULT_MARKER = "__FDE_SIM_RESULT__";

export interface LintResult {
  ok: boolean;
  /** "No problems Python would stop on", or the first error with its line. */
  message: string;
  line: number | null;
}

export interface ToolCaseOutcome {
  name: string;
  /** `setup` means the case itself is broken (a missing row id or file): a scenario problem. */
  status: "ok" | "error" | "timeout" | "setup";
  /** The tool's return value as plain JSON; null unless status is ok. */
  result: unknown;
  error: string | null;
}

export interface ToolRunEnvelope {
  /** Null for reference runs. */
  lint: LintResult | null;
  /** server.py (or solution_tool.py) couldn't be imported, or has no such function. */
  importError: string | null;
  cases: ToolCaseOutcome[];
  /** What the code printed, cut to a few KB. */
  printed: string;
}

export interface ExecutorStatus {
  dockerVersion: string | null;
  dockerVersionOk: boolean;
  /** The oldest engine major this host needs (higher on native Linux). */
  dockerVersionRequired: number;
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
