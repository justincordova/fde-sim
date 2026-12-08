import "server-only";
import { buildCliEnv } from "./cli-env";
import { buildCodexBaseArgs, CODEX_DISABLED_FEATURES } from "./codex-cli";
import { runProcess, withTempDir } from "./process";

export interface CodexVerification {
  ok: boolean;
  problems: string[];
}

/** Feature names from `codex features list` (first column). */
export function parseFeatureNames(output: string): Set<string> {
  return new Set(
    output
      .split("\n")
      .map((line) => line.trim().split(/\s+/)[0] ?? "")
      .filter((name) => /^[a-z0-9_]+$/.test(name))
  );
}

/**
 * Confirms every `--disable` feature name is known to this Codex version, and that the
 * full isolation config (including the web-search override) loads under --strict-config.
 * Running `codex exec` with an empty prompt validates config without calling a model.
 */
export async function verifyCodexIsolation(command = "codex"): Promise<CodexVerification> {
  return withTempDir(async (dir) => {
    const env = buildCliEnv("codex");
    const problems: string[] = [];
    const features = await runProcess(command, ["features", "list"], {
      cwd: dir,
      env,
      stdin: "",
      timeoutMs: 20_000,
    });
    if (features.notFound) return { ok: false, problems: ["codex isn't installed"] };
    const known = parseFeatureNames(features.stdout);
    for (const feature of CODEX_DISABLED_FEATURES) {
      if (!known.has(feature)) problems.push(`unknown Codex feature "${feature}"`);
    }
    const dryRun = await runProcess(command, [...buildCodexBaseArgs(), "-"], {
      cwd: dir,
      env,
      stdin: "",
      timeoutMs: 20_000,
    });
    const output = `${dryRun.stdout}\n${dryRun.stderr}`;
    if (!/no prompt provided/i.test(output)) {
      problems.push(`Codex rejected the isolation settings: ${output.trim().slice(0, 300)}`);
    }
    return { ok: problems.length === 0, problems };
  });
}

const store = globalThis as unknown as { fdeSimCodexVerification?: Promise<CodexVerification> };

/** Cached per server process; `refresh` re-runs it (the setup check does). */
export function getCodexVerification(refresh = false): Promise<CodexVerification> {
  if (refresh || !store.fdeSimCodexVerification) {
    store.fdeSimCodexVerification = verifyCodexIsolation().catch((error: Error) => ({
      ok: false,
      problems: [error.message],
    }));
  }
  return store.fdeSimCodexVerification;
}
