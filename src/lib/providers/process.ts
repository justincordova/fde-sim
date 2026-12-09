import "server-only";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface ProcessResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  notFound: boolean;
}

const MAX_CAPTURE = 20 * 1024 * 1024;
/** After a timeout kill, how long to wait for the pipes to close before giving up on them. */
const KILL_GRACE_MS = 2_000;

/**
 * Runs a command without a shell, feeding `stdin`, killing it after `timeoutMs`.
 *
 * The child gets its own process group, and a timeout kills the whole group: npm-installed
 * CLIs (like `codex`) are Node wrappers that spawn the real binary with inherited stdio, so
 * killing only the wrapper would leave the binary running and the pipes open.
 */
export function runProcess(
  command: string,
  args: string[],
  options: { cwd: string; env: Record<string, string>; stdin: string; timeoutMs: number }
): Promise<ProcessResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    const finish = (result: ProcessResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
      // If something still holds the pipes open, stop waiting for "close".
      setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish({ exitCode: null, stdout, stderr, timedOut, notFound: false });
      }, KILL_GRACE_MS).unref();
    }, options.timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_CAPTURE) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_CAPTURE) stderr += chunk.toString("utf8");
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish({
        exitCode: null,
        stdout,
        stderr: stderr || error.message,
        timedOut,
        notFound: error.code === "ENOENT",
      });
    });
    child.on("close", (code) =>
      finish({ exitCode: code, stdout, stderr, timedOut, notFound: false })
    );
    child.stdin.on("error", () => {
      // The child may exit before reading stdin; its exit status reports the real problem.
    });
    child.stdin.end(options.stdin);
  });
}

/** An empty temp directory for one CLI call, removed afterwards. */
export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "fde-sim-cli-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
