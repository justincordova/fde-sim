import { randomBytes } from "node:crypto";
import { chown, lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  isInSessionRun,
  type KillReason,
  LIMITS,
  type RunOutputFile,
  type RunResult,
  type RunType,
  type SmokeResult,
} from "../../shared/runner.ts";
import { docker, getStatus, infraProblem, killContainer, spawnDocker } from "./docker.ts";
import {
  buildRunArgs,
  buildSmokeArgs,
  containerName,
  MOUNTS,
  writableDirs,
} from "./docker-args.ts";
import {
  readHiddenFactIds,
  readScenarioData,
  readScenarioFile,
  readToolCases,
  resolveScenarioRoot,
  ScenarioFileError,
} from "./scenario-files.ts";
import { PrioritySlots } from "./slots.ts";
import { type ParsedRunRequest, RequestError } from "./validate.ts";

export class InfraError extends Error {}

export interface JobConfig {
  execRoot: string;
  scenariosRoot: string;
  /** Optional private scenarios, looked up after `scenariosRoot`. */
  localScenariosRoot?: string;
}

interface ActiveJob {
  sessionId: string;
  type: RunType;
  kill: (reason: KillReason) => void;
}

const slots = new PrioritySlots(LIMITS.maxConcurrentRuns);
const active = new Map<string, ActiveJob>();
/** Jobs waiting for a slot. A /kill marks them cancelled so they never start. */
const queued = new Map<string, { sessionId: string; type: RunType; cancelled: boolean }>();
const DISK_POLL_MS = 500;
const KILL_RETRY_MS = 1_000;
const STATUS_TTL_MS = 30_000;
let statusCheckedAt = 0;

async function ensureInfraReady() {
  if (Date.now() - statusCheckedAt < STATUS_TTL_MS) return;
  const problem = infraProblem(await getStatus());
  if (problem) throw new InfraError(problem);
  statusCheckedAt = Date.now();
}

export function newJobId(): string {
  return `${Date.now().toString(36)}-${randomBytes(6).toString("hex")}`;
}

function jobDir(config: JobConfig, jobId: string) {
  return path.join(config.execRoot, "jobs", jobId);
}

interface Usage {
  bytes: number;
  entries: number;
}

/** Bytes and entries (files and folders) under a folder, stopping early past the entry cap. */
async function dirUsage(dir: string, usage: Usage = { bytes: 0, entries: 0 }): Promise<Usage> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return usage;
  }
  for (const name of names) {
    usage.entries++;
    if (usage.entries > LIMITS.maxWritableEntries) return usage;
    const full = path.join(dir, name);
    try {
      const stats = await lstat(full);
      if (stats.isDirectory()) await dirUsage(full, usage);
      else usage.bytes += stats.size;
    } catch {
      // The file may have been removed between readdir and lstat.
    }
  }
  return usage;
}

async function collectOutputs(
  root: string,
  prefix: string
): Promise<{ files: RunOutputFile[]; tooLarge: boolean }> {
  const files: RunOutputFile[] = [];
  let total = 0;
  let count = 0;
  const walk = async (dir: string, rel: string): Promise<boolean> => {
    const entries = (await readdir(dir)).sort();
    for (const name of entries) {
      count++;
      if (count > LIMITS.maxWritableEntries) return false;
      const full = path.join(dir, name);
      const relPath = rel ? `${rel}/${name}` : name;
      const stats = await lstat(full);
      if (stats.isDirectory()) {
        if (!(await walk(full, relPath))) return false;
        continue;
      }
      if (!stats.isFile()) continue;
      total += stats.size;
      if (total > LIMITS.maxOutputBytes) return false;
      const content = await readFile(full);
      files.push({
        path: `${prefix}/${relPath}`,
        contentBase64: content.toString("base64"),
        size: stats.size,
        mtimeMs: stats.mtimeMs,
      });
    }
    return true;
  };
  const ok = await walk(root, "");
  return ok ? { files, tooLarge: false } : { files: [], tooLarge: true };
}

/** Stages the job folder from request content and no-follow copies of scenario files. */
async function stageJob(config: JobConfig, jobId: string, req: ParsedRunRequest) {
  const root = jobDir(config, jobId);
  for (const { dir, writable } of MOUNTS[req.type]) {
    const full = path.join(root, dir);
    await mkdir(full, { recursive: true, mode: 0o755 });
    if (writable) await chown(full, LIMITS.runUid, LIMITS.runGid);
  }
  const src = path.join(root, "src");
  const data = path.join(root, "data");
  const scenariosRoot = await resolveScenarioRoot(
    [config.scenariosRoot, ...(config.localScenariosRoot ? [config.localScenariosRoot] : [])],
    req.scenarioId
  );

  switch (req.type) {
    case "assistant":
      await writeFile(path.join(src, "code.py"), req.code ?? "", { mode: 0o644 });
      break;
    case "tests": {
      const cases = await readToolCases(scenariosRoot, req.scenarioId, req.suite ?? "sample");
      await writeFile(path.join(src, "server.py"), req.code ?? "", { mode: 0o644 });
      await writeFile(path.join(src, "cases.json"), JSON.stringify(cases), { mode: 0o644 });
      break;
    }
    case "lint":
      await writeFile(path.join(src, "server.py"), req.code ?? "", { mode: 0o644 });
      break;
    case "reference": {
      const cases = await readToolCases(scenariosRoot, req.scenarioId, "all");
      const script = await readScenarioFile(scenariosRoot, req.scenarioId, "solution_tool.py");
      await writeFile(path.join(src, "script.py"), script, { mode: 0o644 });
      await writeFile(path.join(src, "cases.json"), JSON.stringify(cases), { mode: 0o644 });
      break;
    }
    case "generate": {
      const script = await readScenarioFile(scenariosRoot, req.scenarioId, "generate_data.py");
      await writeFile(path.join(src, "script.py"), script, { mode: 0o644 });
      break;
    }
    case "solution": {
      if (req.naiveFactId) {
        const factIds = await readHiddenFactIds(scenariosRoot, req.scenarioId);
        if (!factIds.includes(req.naiveFactId)) {
          throw new ScenarioFileError(
            `naiveFactId ${req.naiveFactId} is not a hidden fact of this scenario`
          );
        }
      }
      const script = await readScenarioFile(scenariosRoot, req.scenarioId, "solution.py");
      await writeFile(path.join(src, "script.py"), script, { mode: 0o644 });
      break;
    }
  }

  if (req.type !== "generate" && req.type !== "lint") {
    for (const file of await readScenarioData(scenariosRoot, req.scenarioId)) {
      await writeFile(path.join(data, file.name), file.content, { mode: 0o644 });
    }
  }
}

/**
 * More waiting runs than this for one session means a loop or a flood, not a person. Validation
 * queues one solution run per hidden fact at once, so this stays well above that.
 */
export const MAX_QUEUED_PER_SESSION = 32;

export async function runJob(config: JobConfig, req: ParsedRunRequest): Promise<RunResult> {
  await ensureInfraReady();
  const waiting = [...queued.values()].filter((t) => t.sessionId === req.sessionId).length;
  if (waiting >= MAX_QUEUED_PER_SESSION)
    throw new RequestError(`too many runs are already waiting for session ${req.sessionId}`);
  const jobId = newJobId();
  const root = jobDir(config, jobId);
  try {
    // Files are staged only once a slot is free, so queued jobs can't fill the job volume.
    const queuedAt = Date.now();
    const ticket = { sessionId: req.sessionId, type: req.type, cancelled: false };
    queued.set(jobId, ticket);
    let release: () => void;
    try {
      release = await slots.acquire(isInSessionRun(req.type));
    } finally {
      queued.delete(jobId);
    }
    const queuedMs = Date.now() - queuedAt;
    try {
      if (ticket.cancelled) return cancelledResult(jobId, queuedMs);
      await stageJob(config, jobId, req);
      return await executeStaged(config, jobId, req, queuedMs);
    } finally {
      // The job folder goes before the slot does, so folders never outnumber slots; the slot is
      // released even if the delete fails.
      try {
        await rm(root, { recursive: true, force: true });
      } finally {
        release();
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** A run killed (at the deadline) while it was still waiting for a slot: it never started. */
function cancelledResult(jobId: string, queuedMs: number): RunResult {
  return {
    jobId,
    exitCode: null,
    durationMs: 0,
    queuedMs,
    killReason: "deadline",
    stdout: "",
    stderr: "",
    stdoutTruncated: false,
    stderrTruncated: false,
    outputs: [],
    outputTooLarge: false,
  };
}

/** Docker's own failures (exit 125) start with "docker:"; user code can also exit 125. */
export function isDockerStartFailure(exitCode: number | null, stderr: string): boolean {
  return exitCode === 125 && /^docker: /m.test(stderr);
}

async function executeStaged(
  config: JobConfig,
  jobId: string,
  req: ParsedRunRequest,
  queuedMs: number
): Promise<RunResult> {
  const root = jobDir(config, jobId);
  const name = containerName(jobId);
  const writable = writableDirs(req.type).map((d) => path.join(root, d));
  let killReason: KillReason | null = null;
  let killRetry: ReturnType<typeof setInterval> | null = null;
  const kill = (reason: KillReason) => {
    if (killReason) return;
    killReason = reason;
    void killContainer(name);
    // The container may not exist yet (docker run still starting), so keep trying until the run ends.
    killRetry = setInterval(() => void killContainer(name), KILL_RETRY_MS);
  };
  active.set(jobId, { sessionId: req.sessionId, type: req.type, kill });

  const startedAt = Date.now();
  const timer = setTimeout(() => kill("timeout"), req.timeoutMs);
  let polling = false;
  const diskPoll = setInterval(async () => {
    if (polling || killReason) return;
    polling = true;
    try {
      const usage: Usage = { bytes: 0, entries: 0 };
      for (const dir of writable) await dirUsage(dir, usage);
      if (usage.bytes > LIMITS.maxWritableBytes || usage.entries > LIMITS.maxWritableEntries) {
        kill("disk");
      }
    } finally {
      polling = false;
    }
  }, DISK_POLL_MS);

  try {
    const run = spawnDocker(
      buildRunArgs({
        jobId,
        type: req.type,
        sessionId: req.sessionId,
        timeoutMs: req.timeoutMs,
        naiveFactId: req.naiveFactId,
      })
    );
    const { exitCode, stdout, stderr } = await run.done;
    const durationMs = Date.now() - startedAt;

    if (isDockerStartFailure(exitCode, stderr.text) && !killReason) {
      statusCheckedAt = 0;
      throw new InfraError(
        `Docker could not start the run container: ${stderr.text.trim().slice(0, 500)}`
      );
    }

    let outputs: RunOutputFile[] = [];
    let outputTooLarge = killReason === "disk";
    if (!outputTooLarge) {
      for (const dir of writableDirs(req.type)) {
        const collected = await collectOutputs(path.join(root, dir), dir);
        if (collected.tooLarge) {
          outputTooLarge = true;
          outputs = [];
          break;
        }
        outputs.push(...collected.files);
      }
    }

    return {
      jobId,
      exitCode,
      durationMs,
      queuedMs,
      killReason,
      stdout: stdout.text,
      stderr: stderr.text,
      stdoutTruncated: stdout.truncated,
      stderrTruncated: stderr.truncated,
      outputs,
      outputTooLarge,
    };
  } finally {
    clearTimeout(timer);
    clearInterval(diskPoll);
    if (killRetry) clearInterval(killRetry);
    active.delete(jobId);
  }
}

export function killSessionRuns(sessionId: string, type: RunType): number {
  let count = 0;
  for (const ticket of queued.values()) {
    if (ticket.sessionId === sessionId && ticket.type === type && !ticket.cancelled) {
      ticket.cancelled = true;
      count++;
    }
  }
  for (const job of active.values()) {
    if (job.sessionId === sessionId && job.type === type) {
      job.kill("deadline");
      count++;
    }
  }
  return count;
}

export async function runSmoke(): Promise<SmokeResult> {
  const problem = infraProblem(await getStatus());
  if (problem)
    return { ok: false, durationMs: 0, pandasVersion: null, networkBlocked: false, error: problem };
  const startedAt = Date.now();
  const run = spawnDocker(buildSmokeArgs(newJobId()));
  const { exitCode, stdout, stderr } = await run.done;
  const durationMs = Date.now() - startedAt;
  try {
    const parsed = JSON.parse(stdout.text.trim().split("\n").pop() ?? "") as {
      pandas: string;
      networkBlocked: boolean;
    };
    return {
      ok: exitCode === 0 && parsed.networkBlocked,
      durationMs,
      pandasVersion: parsed.pandas,
      networkBlocked: parsed.networkBlocked,
      error: parsed.networkBlocked ? null : "The run container could reach the network.",
    };
  } catch {
    return {
      ok: false,
      durationMs,
      pandasVersion: null,
      networkBlocked: false,
      error: `Smoke test failed (exit ${exitCode}): ${stderr.text.slice(0, 500)}`,
    };
  }
}

/** Removes leftover containers (found by label, so only fde-sim's own) and job folders from a previous executor process. */
export async function cleanupLeftovers(config: JobConfig) {
  const ids = (await docker(["ps", "-aq", "--filter", "label=fde-sim.job"]))
    .split("\n")
    .filter(Boolean);
  if (ids.length > 0) await docker(["rm", "-f", ...ids], 60_000);
  await rm(path.join(config.execRoot, "jobs"), { recursive: true, force: true });
  await mkdir(path.join(config.execRoot, "jobs"), { recursive: true, mode: 0o755 });
}
