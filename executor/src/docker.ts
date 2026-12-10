import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { ExecutorStatus } from "../../shared/runner.ts";
import {
  LIMITS,
  MIN_DOCKER_ENGINE_MAJOR,
  minDockerEngineMajor,
  RUNNER_IMAGE,
  RUNNER_VERSION,
  RUNNER_VERSION_LABEL,
} from "../../shared/runner.ts";

const execFileAsync = promisify(execFile);

export async function docker(args: string[], timeoutMs = 15_000): Promise<string> {
  const { stdout } = await execFileAsync("docker", args, {
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout.trim();
}

export interface CappedStream {
  text: string;
  truncated: boolean;
}

export interface SpawnedRun {
  done: Promise<{ exitCode: number | null; stdout: CappedStream; stderr: CappedStream }>;
}

/** Runs `docker <args>` and captures stdout/stderr, each capped at LIMITS.maxStreamBytes. */
export function spawnDocker(args: string[]): SpawnedRun {
  const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
  const capture = (stream: NodeJS.ReadableStream) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let truncated = false;
    stream.on("data", (chunk: Buffer) => {
      if (size >= LIMITS.maxStreamBytes) {
        truncated = true;
        return;
      }
      const room = LIMITS.maxStreamBytes - size;
      if (chunk.length > room) {
        chunks.push(chunk.subarray(0, room));
        size += room;
        truncated = true;
      } else {
        chunks.push(chunk);
        size += chunk.length;
      }
    });
    return () => ({ text: Buffer.concat(chunks).toString("utf8"), truncated });
  };
  const out = capture(child.stdout);
  const err = capture(child.stderr);
  const done = new Promise<{ exitCode: number | null; stdout: CappedStream; stderr: CappedStream }>(
    (resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => resolve({ exitCode: code, stdout: out(), stderr: err() }));
    }
  );
  return { done };
}

export async function killContainer(name: string): Promise<void> {
  try {
    await docker(["kill", name], 10_000);
  } catch {
    // The container may already have exited; `--rm` removes it either way.
  }
}

export async function getStatus(): Promise<ExecutorStatus> {
  const status: ExecutorStatus = {
    dockerVersion: null,
    dockerVersionOk: false,
    dockerVersionRequired: MIN_DOCKER_ENGINE_MAJOR,
    rootless: false,
    runnerImagePresent: false,
    runnerVersion: null,
    expectedRunnerVersion: RUNNER_VERSION,
    error: null,
  };
  try {
    status.dockerVersion = await docker(["version", "--format", "{{.Server.Version}}"]);
    const major = Number.parseInt(status.dockerVersion.split(".")[0] ?? "", 10);
    const [operatingSystem = "", hostName = ""] = (
      await docker(["info", "--format", "{{.OperatingSystem}}\n{{.Name}}"])
    ).split("\n");
    status.dockerVersionRequired = minDockerEngineMajor(operatingSystem, hostName);
    status.dockerVersionOk = Number.isFinite(major) && major >= status.dockerVersionRequired;
    const securityOptions = await docker(["info", "--format", "{{json .SecurityOptions}}"]);
    status.rootless = securityOptions.includes("name=rootless");
  } catch (error) {
    status.error = `Docker is not reachable: ${(error as Error).message}`;
    return status;
  }
  try {
    const label = await docker([
      "image",
      "inspect",
      RUNNER_IMAGE,
      "--format",
      `{{index .Config.Labels "${RUNNER_VERSION_LABEL}"}}`,
    ]);
    status.runnerImagePresent = true;
    status.runnerVersion = label || null;
  } catch {
    status.runnerImagePresent = false;
  }
  return status;
}

export function isStatusHealthy(status: ExecutorStatus): boolean {
  return (
    status.error === null &&
    status.dockerVersionOk &&
    !status.rootless &&
    status.runnerImagePresent &&
    status.runnerVersion === status.expectedRunnerVersion
  );
}

/** Describes why runs can't start, in words a user can act on. Null when healthy. */
export function infraProblem(status: ExecutorStatus): string | null {
  if (status.error) return "Docker isn't reachable. Start OrbStack or Docker, then try again.";
  if (status.rootless) return "Rootless Docker isn't supported in v1.";
  if (!status.dockerVersionOk) {
    return `Docker Engine ${status.dockerVersionRequired} or later is required (found ${status.dockerVersion}).`;
  }
  if (!status.runnerImagePresent)
    return "The runner image is missing. Run `docker compose up --build`.";
  if (status.runnerVersion !== status.expectedRunnerVersion) {
    return "The runner image is out of date. Run `docker compose up --build`.";
  }
  return null;
}
