// Scenario tooling for authors and CI. Needs the executor (`pnpm dev:executor`).
//
//   pnpm scenarios:validate [--strict | --rebuild] [id ...]
//       Validates scenarios (all by default). Without a flag, seeds and verified scenarios
//       run strict mode and the rest run rebuild mode. CI passes --strict.
//   pnpm scenarios:lock [id ...]
//       Writes scenarios/seeds.lock.json with the current content hash of each seed.
//   pnpm scenarios:check-lock
//       Fails if seeds.lock.json doesn't match the seed folders.
import { existsSync } from "node:fs";
import path from "node:path";

const envFile = path.resolve(".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { contentHash } = await import("@/lib/scenarios/hash");
const { listScenarioIds, loadSeedManifest, scenarioDir, scenariosRoot, SEED_MANIFEST } =
  await import("@/lib/scenarios/store");
const { InfraUnavailable, validateScenario } = await import("@/lib/scenarios/validate");
const { writeJsonAtomic } = await import("@/lib/fs/atomic");

const [command, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith("--")));
const named = rest.filter((a) => !a.startsWith("--"));
const ids = named.length > 0 ? named : await listScenarioIds();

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
      out(`${record.result === "passed" ? "PASS" : "FAIL"}  ${id}  (${record.mode}, ${seconds} s)`);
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
  const existing = await loadSeedManifest();
  for (const id of ids) existing.set(id, await contentHash(scenarioDir(id)));
  const seeds = [...existing.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, hash]) => ({ id, hash }));
  await writeJsonAtomic(path.join(scenariosRoot(), SEED_MANIFEST), { seeds });
  for (const seed of seeds) out(`${seed.hash.slice(0, 12)}  ${seed.id}`);
}

async function checkLock() {
  const manifest = await loadSeedManifest();
  const all = await listScenarioIds();
  let bad = 0;
  for (const [id, hash] of manifest) {
    if (!all.includes(id)) {
      out(`MISSING  ${id} is in ${SEED_MANIFEST} but has no folder`);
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
    out("usage: scenarios.ts validate [--strict|--rebuild] [id...] | lock [id...] | check-lock");
    process.exitCode = 2;
}
