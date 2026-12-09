// Scenario tooling for authors and CI. Needs the executor (`pnpm dev:executor`).
//
//   pnpm scenarios:validate [--strict | --rebuild] [--repo | --local] [id ...]
//       Validates scenarios (all by default, including scenarios.local/; --repo or --local
//       picks one folder). Without a mode flag, seeds, local and verified scenarios run strict
//       mode and the rest run rebuild mode. CI passes --strict.
//   pnpm scenarios:lock [id ...]
//       Records the current content hash of each seed in scenarios/seeds.lock.json. With no
//       ids it re-locks only the seeds already listed; name an id to add a new seed. Every
//       scenario locked must have passed validation for its current content. Local scenarios
//       can't be locked.
//   pnpm scenarios:check-lock
//       Fails if seeds.lock.json doesn't match the seed folders.
import { existsSync } from "node:fs";
import path from "node:path";

const envFile = path.resolve(".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { contentHash } = await import("@/lib/scenarios/hash");
const {
  listScenarioIds,
  loadSeedManifest,
  scenarioDir,
  scenarioSource,
  scenarioStatus,
  scenariosRoot,
  SEED_MANIFEST,
} = await import("@/lib/scenarios/store");
const { InfraUnavailable, validateScenario } = await import("@/lib/scenarios/validate");
const { writeJsonAtomic } = await import("@/lib/fs/atomic");

const [command, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith("--")));
const named = rest.filter((a) => !a.startsWith("--"));
const source = flags.has("--local") ? "local" : flags.has("--repo") ? "repo" : null;
const ids =
  named.length > 0
    ? named
    : (await listScenarioIds()).filter((id) => source === null || scenarioSource(id) === source);

function out(line: string) {
  process.stdout.write(`${line}\n`);
}

async function validate() {
  const mode = flags.has("--strict") ? "strict" : flags.has("--rebuild") ? "rebuild" : undefined;
  let failed = 0;
  for (const id of ids) {
    const started = Date.now();
    try {
      const record = await validateScenario(id, { mode });
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      const where = scenarioSource(id) === "local" ? ", local" : "";
      out(
        `${record.result === "passed" ? "PASS" : "FAIL"}  ${id}  (${record.mode}${where}, ${seconds} s)`
      );
      for (const error of record.errors) out(`      ${error}`);
      if (record.result !== "passed") failed++;
    } catch (error) {
      failed++;
      if (error instanceof InfraUnavailable) {
        out(`ERROR ${id}: infrastructure unavailable, nothing recorded: ${error.message}`);
      } else {
        out(`ERROR ${id}: ${(error as Error).message}`);
      }
    }
  }
  process.exitCode = failed > 0 ? 1 : 0;
}

async function lock() {
  const existing = await loadSeedManifest({ strict: true });
  const toLock = named.length > 0 ? named : [...existing.keys()];
  const all = await listScenarioIds();
  let refused = 0;
  for (const id of toLock) {
    if (!all.includes(id)) {
      out(`REFUSED  ${id}: no such scenario folder`);
      refused++;
      continue;
    }
    if (scenarioSource(id) === "local") {
      out(`REFUSED  ${id}: it's a local scenario (scenarios.local/), which is never a seed`);
      refused++;
      continue;
    }
    // Validation state is keyed by content hash, so this only passes for the content being locked.
    const status = await scenarioStatus(id, new Map());
    if (status.validation?.result !== "passed") {
      out(
        `REFUSED  ${id}: its current content hasn't passed validation (run pnpm scenarios:validate ${id})`
      );
      refused++;
      continue;
    }
    existing.set(id, status.hash);
  }
  if (refused > 0) {
    process.exitCode = 1;
    return;
  }
  const seeds = [...existing.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, hash]) => ({ id, hash }));
  await writeJsonAtomic(path.join(scenariosRoot(), SEED_MANIFEST), { seeds });
  for (const seed of seeds) out(`${seed.hash.slice(0, 12)}  ${seed.id}`);
}

async function checkLock() {
  const manifest = await loadSeedManifest({ strict: true });
  const all = await listScenarioIds();
  let bad = 0;
  for (const [id, hash] of manifest) {
    if (!all.includes(id)) {
      out(`MISSING  ${id} is in ${SEED_MANIFEST} but has no folder`);
      bad++;
    } else if (scenarioSource(id) === "local") {
      out(`LOCAL    ${id} is in ${SEED_MANIFEST} but only exists in scenarios.local/`);
      bad++;
    } else if ((await contentHash(scenarioDir(id))) !== hash) {
      out(`CHANGED  ${id} doesn't match its hash in ${SEED_MANIFEST}`);
      bad++;
    } else {
      out(`OK       ${id}`);
    }
  }
  process.exitCode = bad > 0 ? 1 : 0;
}

switch (command) {
  case "validate":
    await validate();
    break;
  case "lock":
    await lock();
    break;
  case "check-lock":
    await checkLock();
    break;
  default:
    out(
      "usage: scenarios.ts validate [--strict|--rebuild] [--repo|--local] [id...] | lock [id...] | check-lock"
    );
    process.exitCode = 2;
}
