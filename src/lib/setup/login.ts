import "server-only";
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { childLogger } from "@/lib/logger";
import { buildCliEnv } from "@/lib/providers/cli-env";
import { storeClaudeToken } from "./claude-token";
import { parseClaudeToken, parseClaudeUrl, parseCodexDevice, tail } from "./login-parse";

const log = childLogger("setup-login");

export type LoginProvider = "claude" | "codex";

/**
 * Signing a CLI in from Settings. The official CLIs do the OAuth themselves; this only drives
 * them and shows their link and code in the browser:
 * - Codex: `codex login --device-auth`. Open the link, enter the code, and the CLI saves the login.
 * - Claude: `claude setup-token`. Open the link, approve, paste the code shown back here; the CLI
 *   prints a long-lived token, which is stored for the `claude` CLI only.
 */
export interface LoginJob {
  id: string;
  provider: LoginProvider;
  state: "starting" | "open-link" | "verifying" | "done" | "failed" | "cancelled";
  url: string | null;
  /** Codex only: the code to type on OpenAI's page. */
  userCode: string | null;
  /** Claude only: the user pastes a code from Anthropic's page back into the CLI. */
  needsCode: boolean;
  error: string | null;
  startedAt: string;
}

const TIMEOUT_MS = 15 * 60_000;

interface Store {
  job: LoginJob | null;
  child: ChildProcess | null;
  timer: ReturnType<typeof setTimeout> | null;
}
const g = globalThis as unknown as { __fdeSimLogin?: Store };
if (!g.__fdeSimLogin) g.__fdeSimLogin = { job: null, child: null, timer: null };
const store: Store = g.__fdeSimLogin;

export function loginStatus(): LoginJob | null {
  return store.job;
}

function update(id: string, patch: Partial<LoginJob>) {
  if (store.job?.id !== id) return;
  store.job = { ...store.job, ...patch };
}

function stop() {
  if (store.timer) clearTimeout(store.timer);
  store.timer = null;
  const child = store.child;
  store.child = null;
  if (child?.pid !== undefined && child.exitCode === null) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
}

export function cancelLogin(): LoginJob | null {
  if (store.job && !["done", "failed"].includes(store.job.state)) {
    update(store.job.id, { state: "cancelled" });
  }
  stop();
  return store.job;
}

/** The CLI wrapped in a pseudo-terminal: `claude setup-token` is interactive and needs one. */
function claudeCommand(): [string, string[]] {
  const inner = "stty cols 4000 rows 50 2>/dev/null; exec claude setup-token";
  return process.platform === "darwin"
    ? ["script", ["-q", "/dev/null", "sh", "-c", inner]]
    : ["script", ["-qfc", inner, "/dev/null"]];
}

export async function startLogin(provider: LoginProvider): Promise<LoginJob> {
  cancelLogin();
  const id = Math.random().toString(36).slice(2, 10);
  const job: LoginJob = {
    id,
    provider,
    state: "starting",
    url: null,
    userCode: null,
    needsCode: provider === "claude",
    error: null,
    startedAt: new Date().toISOString(),
  };
  store.job = job;

  const cwd = await mkdtemp(path.join(os.tmpdir(), "fde-sim-login-"));
  const env = buildCliEnv(provider, process.env, null);
  // Sign in fresh: an existing token would make `claude` skip the flow.
  delete env.CLAUDE_CODE_OAUTH_TOKEN;
  env.TERM = "xterm-256color";
  const [command, args]: [string, string[]] =
    provider === "claude" ? claudeCommand() : ["codex", ["login", "--device-auth"]];

  const child: ChildProcess = spawn(command, args, {
    cwd,
    env: env as NodeJS.ProcessEnv,
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
  });
  store.child = child;
  let output = "";
  let tokenSaved = false;

  const onData = (chunk: Buffer) => {
    if (store.job?.id !== id) return;
    output = (output + chunk.toString("utf8")).slice(-200_000);
    if (provider === "codex") {
      const device = parseCodexDevice(output);
      if (device && store.job.state === "starting") {
        update(id, { state: "open-link", url: device.url, userCode: device.code });
      }
      return;
    }
    const url = parseClaudeUrl(output);
    if (url && store.job.state === "starting") update(id, { state: "open-link", url });
    const token = parseClaudeToken(output);
    if (token && !tokenSaved) {
      tokenSaved = true;
      output = "";
      void storeClaudeToken(token).then(
        () => {
          update(id, { state: "done" });
          stop();
        },
        (error: unknown) => {
          log.error({ err: error }, "couldn't save the Claude token");
          update(id, { state: "failed", error: "Signed in, but the token couldn't be saved." });
          stop();
        }
      );
    }
  };
  child.stdout?.on("data", onData);
  child.stderr?.on("data", onData);
  child.on("error", (error: NodeJS.ErrnoException) => {
    update(id, {
      state: "failed",
      error:
        error.code === "ENOENT"
          ? `${provider === "claude" ? "claude (or script)" : "codex"} isn't installed here.`
          : error.message,
    });
  });
  child.on("close", (code: number | null) => {
    void rm(cwd, { recursive: true, force: true });
    if (store.job?.id !== id || ["done", "cancelled", "failed"].includes(store.job.state)) return;
    if (provider === "codex" && code === 0) {
      update(id, { state: "done" });
    } else if (!tokenSaved) {
      update(id, {
        state: "failed",
        error:
          `Sign-in didn't finish${code === null ? "" : ` (exit ${code})`}. ${tail(output)}`.trim(),
      });
    }
  });

  store.timer = setTimeout(() => {
    update(id, { state: "failed", error: "Sign-in timed out after 15 minutes. Start again." });
    stop();
  }, TIMEOUT_MS);
  store.timer.unref?.();
  return store.job;
}

/** Claude: the code shown on Anthropic's page after approving, typed back into the CLI. */
export function submitLoginCode(code: string): LoginJob {
  const job = store.job;
  const ready = job?.provider === "claude" && job.state === "open-link";
  if (!job || !ready || !store.child?.stdin) {
    throw new LoginError("There's no Claude sign-in waiting for a code. Start again.");
  }
  store.child.stdin.write(`${code.trim()}\r`);
  update(job.id, { state: "verifying" });
  // A rejected code leaves the CLI waiting; don't spin forever.
  setTimeout(() => {
    if (store.job?.id === job.id && store.job.state === "verifying") {
      update(job.id, {
        state: "failed",
        error: "Claude didn't accept that code. Start again and paste the newest code.",
      });
      stop();
    }
  }, 60_000).unref?.();
  return store.job as LoginJob;
}

export class LoginError extends Error {}
