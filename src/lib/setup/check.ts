import "server-only";
import { PROVIDER_PREFERENCE, type ProviderId, TESTED_CLI_VERSIONS } from "@/constants/roles";
import { defaultConfigFor, type RoleConfig } from "@/lib/config/schema";
import { loadRoleConfig, saveRoleConfig } from "@/lib/config/store";
import { env } from "@/lib/env";
import { ExecutorError, getExecutor } from "@/lib/executor";
import { buildCliEnv } from "@/lib/providers/cli-env";
import { getCodexVerification } from "@/lib/providers/codex-verify";
import { runProcess, withTempDir } from "@/lib/providers/process";
import { MIN_DOCKER_ENGINE_MAJOR } from "../../../shared/runner.ts";

export type CheckStatus = "ok" | "warn" | "fail";

export interface CheckItem {
  id: string;
  group: "docker" | "ai";
  label: string;
  status: CheckStatus;
  detail: string;
  /** A command or step that fixes a failed check. */
  fix?: string;
}

export interface ProviderAvailability {
  available: boolean;
  detail: string;
}

export interface SetupReport {
  checkedAt: string;
  items: CheckItem[];
  providers: Record<ProviderId, ProviderAvailability>;
  dockerReady: boolean;
}

/** Compares dotted versions numerically. Negative when a < b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function extractVersion(output: string): string | null {
  return /(\d+\.\d+\.\d+)/.exec(output)?.[1] ?? null;
}

const inContainer = () => env.FDE_SIM_UID_SOURCE !== undefined;

async function cli(command: string, args: string[], cliName: "claude" | "codex") {
  return withTempDir((dir) =>
    runProcess(command, args, { cwd: dir, env: buildCliEnv(cliName), stdin: "", timeoutMs: 20_000 })
  );
}

async function dockerChecks(): Promise<{ items: CheckItem[]; ready: boolean }> {
  const items: CheckItem[] = [];
  const executor = getExecutor();
  let status: Awaited<ReturnType<typeof executor.status>>;
  try {
    status = await executor.status();
  } catch (error) {
    const message = error instanceof ExecutorError ? error.message : String(error);
    items.push({
      id: "executor",
      group: "docker",
      label: "Executor",
      status: "fail",
      detail: message,
      fix: inContainer() ? "docker compose up --build" : "pnpm dev:executor",
    });
    return { items, ready: false };
  }
  items.push({
    id: "executor",
    group: "docker",
    label: "Executor",
    status: "ok",
    detail: "Reachable",
  });

  if (status.error) {
    items.push({
      id: "docker",
      group: "docker",
      label: "Docker",
      status: "fail",
      detail: status.error,
      fix: "Start OrbStack or Docker",
    });
    return { items, ready: false };
  }
  items.push({
    id: "docker",
    group: "docker",
    label: "Docker Engine",
    status: status.dockerVersionOk && !status.rootless ? "ok" : "fail",
    detail: status.rootless
      ? "Rootless Docker isn't supported in v1"
      : status.dockerVersionOk
        ? `Version ${status.dockerVersion}`
        : `Version ${status.dockerVersion}; ${status.dockerVersionRequired ?? MIN_DOCKER_ENGINE_MAJOR} or later is required`,
    fix: status.rootless
      ? "Use a rootful Docker Engine"
      : status.dockerVersionOk
        ? undefined
        : "Update Docker",
  });

  const runnerOk =
    status.runnerImagePresent && status.runnerVersion === status.expectedRunnerVersion;
  items.push({
    id: "runner",
    group: "docker",
    label: "Runner image",
    status: runnerOk ? "ok" : "fail",
    detail: !status.runnerImagePresent
      ? "Missing"
      : runnerOk
        ? `Version ${status.runnerVersion}`
        : `Version ${status.runnerVersion ?? "unknown"}, expected ${status.expectedRunnerVersion}`,
    fix: runnerOk ? undefined : "docker compose up --build",
  });

  let ready = runnerOk && status.dockerVersionOk && !status.rootless;
  if (ready) {
    const smoke = await executor.smoke().catch((error: Error) => ({
      ok: false,
      durationMs: 0,
      pandasVersion: null,
      networkBlocked: false,
      error: error.message,
    }));
    items.push({
      id: "smoke",
      group: "docker",
      label: "Test run",
      status: smoke.ok ? "ok" : "fail",
      detail: smoke.ok
        ? `pandas ${smoke.pandasVersion}, network blocked, ${(smoke.durationMs / 1000).toFixed(1)} s`
        : (smoke.error ?? "failed"),
    });
    ready = smoke.ok;
  }

  const uidSource = env.FDE_SIM_UID_SOURCE;
  if (uidSource) {
    const failed = uidSource === "probe-failed";
    items.push({
      id: "uid",
      group: "docker",
      label: "File ownership",
      status: failed ? "fail" : "ok",
      detail: failed
        ? "The app can't write to data/ as the detected user"
        : `Writing files as uid ${env.FDE_SIM_RUNTIME_UID} (${uidSource === "probe" ? "remapped by Docker" : uidSource === "owner" ? "owner of data/" : "FDE_SIM_UID"})`,
      fix: failed
        ? "Set FDE_SIM_UID and FDE_SIM_GID in .env.local, then docker compose up -d"
        : undefined,
    });
  }
  return { items, ready };
}

async function claudeCheck(): Promise<{ item: CheckItem; availability: ProviderAvailability }> {
  const loginFix = inContainer()
    ? "docker compose exec -it app fde-sim-login claude"
    : "claude   (then log in)";
  const version = await cli("claude", ["--version"], "claude");
  if (version.notFound) {
    return {
      item: {
        id: "claude",
        group: "ai",
        label: "Claude Code CLI",
        status: "fail",
        detail: "Not installed",
        fix: "npm i -g @anthropic-ai/claude-code",
      },
      availability: { available: false, detail: "Not installed" },
    };
  }
  const v = extractVersion(version.stdout) ?? "unknown";
  const old = v !== "unknown" && compareVersions(v, TESTED_CLI_VERSIONS.claude) < 0;
  const auth = await cli("claude", ["auth", "status"], "claude");
  let loggedIn = false;
  try {
    loggedIn = (JSON.parse(auth.stdout) as { loggedIn?: boolean }).loggedIn === true;
  } catch {
    loggedIn = false;
  }
  const detail = `Version ${v}${old ? ` (older than the tested ${TESTED_CLI_VERSIONS.claude})` : ""}. ${
    loggedIn ? "Sign-in found. Use Test to confirm it works." : "Not signed in."
  }`;
  return {
    item: {
      id: "claude",
      group: "ai",
      label: "Claude Code CLI",
      status: loggedIn ? (old ? "warn" : "ok") : "fail",
      detail,
      fix: loggedIn ? undefined : loginFix,
    },
    availability: { available: loggedIn, detail },
  };
}

async function codexCheck(): Promise<{ item: CheckItem; availability: ProviderAvailability }> {
  const loginFix = inContainer()
    ? "docker compose exec -it app fde-sim-login codex"
    : "codex login";
  const version = await cli("codex", ["--version"], "codex");
  if (version.notFound) {
    return {
      item: {
        id: "codex",
        group: "ai",
        label: "Codex CLI",
        status: "fail",
        detail: "Not installed",
        fix: "npm i -g @openai/codex",
      },
      availability: { available: false, detail: "Not installed" },
    };
  }
  const v = extractVersion(version.stdout) ?? "unknown";
  const old = v !== "unknown" && compareVersions(v, TESTED_CLI_VERSIONS.codex) < 0;
  const login = await cli("codex", ["login", "status"], "codex");
  const loggedIn = login.exitCode === 0 && /logged in/i.test(`${login.stdout}${login.stderr}`);
  const verification = await getCodexVerification(true);
  const blocked = !verification.ok;
  const detail = blocked
    ? `Blocked: ${verification.problems.join("; ")}`
    : `Version ${v}${old ? ` (older than the tested ${TESTED_CLI_VERSIONS.codex})` : ""}. ${
        loggedIn ? "Sign-in found. Use Test to confirm it works." : "Not signed in."
      }`;
  return {
    item: {
      id: "codex",
      group: "ai",
      label: "Codex CLI",
      status: blocked || !loggedIn ? "fail" : old ? "warn" : "ok",
      detail,
      fix: blocked
        ? `Install Codex ${TESTED_CLI_VERSIONS.codex} (docker compose up --build)`
        : loggedIn
          ? undefined
          : loginFix,
    },
    availability: { available: loggedIn && !blocked, detail },
  };
}

function keyCheck(provider: "anthropic-api" | "openai-api") {
  const name = provider === "anthropic-api" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
  const present = Boolean(
    provider === "anthropic-api" ? env.ANTHROPIC_API_KEY : env.OPENAI_API_KEY
  );
  const detail = present ? "Present in .env.local" : "Not set (optional)";
  return {
    item: {
      id: provider,
      group: "ai" as const,
      label: name,
      status: present ? ("ok" as const) : ("warn" as const),
      detail,
    },
    availability: { available: present, detail },
  };
}

export async function runSetupCheck(): Promise<SetupReport> {
  const [docker, claude, codex] = await Promise.all([dockerChecks(), claudeCheck(), codexCheck()]);
  const anthropic = keyCheck("anthropic-api");
  const openai = keyCheck("openai-api");
  return {
    checkedAt: new Date().toISOString(),
    items: [...docker.items, claude.item, codex.item, anthropic.item, openai.item],
    providers: {
      "claude-cli": claude.availability,
      "codex-cli": codex.availability,
      "anthropic-api": anthropic.availability,
      "openai-api": openai.availability,
    },
    dockerReady: docker.ready,
  };
}

/** Picks the first available provider, in preference order. */
export function pickProvider(
  providers: Record<ProviderId, ProviderAvailability>
): ProviderId | null {
  return PROVIDER_PREFERENCE.find((p) => providers[p].available) ?? null;
}

/**
 * Returns the role config, writing a working default on first run.
 * Null when no provider is available yet.
 */
export async function ensureRoleConfig(): Promise<{
  config: RoleConfig | null;
  autoConfigured: boolean;
}> {
  const existing = await loadRoleConfig();
  if (existing) return { config: existing, autoConfigured: false };
  const [claude, codex] = await Promise.all([claudeCheck(), codexCheck()]);
  const provider = pickProvider({
    "claude-cli": claude.availability,
    "codex-cli": codex.availability,
    "anthropic-api": keyCheck("anthropic-api").availability,
    "openai-api": keyCheck("openai-api").availability,
  });
  if (!provider) return { config: null, autoConfigured: false };
  const config = defaultConfigFor(provider);
  await saveRoleConfig(config);
  return { config, autoConfigured: true };
}
