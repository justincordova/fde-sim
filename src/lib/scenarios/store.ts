import "server-only";
import { lstatSync } from "node:fs";
import { lstat, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod/v4";
import { parseCsv } from "@/lib/csv";
import { env } from "@/lib/env";
import {
  MAX_DATA_FILE_BYTES,
  readJsonIfExists,
  readRegularFile,
  readRegularJsonIfExists,
  writeFileAtomic,
  writeJsonAtomic,
} from "@/lib/fs/atomic";
import { childLogger } from "@/lib/logger";
import { DATA_FILE_RE, RUNNER_VERSION, SCENARIO_ID_RE } from "../../../shared/runner.ts";
import { contentHash } from "./hash";
import { type AnswerKey, AnswerKeySchema, type Scenario, ScenarioSchema } from "./schema";
import { type PublicTool, toPublicTool } from "./tool";

export const SEED_MANIFEST = "seeds.lock.json";
const log = childLogger("scenarios");

export function scenariosRoot(): string {
  return env.FDE_SIM_SCENARIOS_DIR;
}

/** Private scenarios (git-ignored), loaded next to the repo's. The folder may not exist. */
export function localScenariosRoot(): string {
  return env.FDE_SIM_LOCAL_SCENARIOS_DIR;
}

export type ScenarioSource = "repo" | "local";

function isRealDir(dir: string): boolean {
  try {
    return lstatSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Where a scenario lives. The repo's folder wins when both have the id, so a local scenario
 * can never shadow a seed. Ids found in neither resolve to the repo (where new ones are written).
 */
export function scenarioSource(id: string): ScenarioSource {
  if (!SCENARIO_ID_RE.test(id)) throw new Error(`invalid scenario id: ${id}`);
  if (isRealDir(path.join(/*turbopackIgnore: true*/ scenariosRoot(), id))) return "repo";
  return isRealDir(path.join(/*turbopackIgnore: true*/ localScenariosRoot(), id))
    ? "local"
    : "repo";
}

export function scenarioDir(id: string): string {
  const root = scenarioSource(id) === "local" ? localScenariosRoot() : scenariosRoot();
  return path.join(/*turbopackIgnore: true*/ root, id);
}

async function scenarioIdsIn(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && SCENARIO_ID_RE.test(e.name)).map((e) => e.name);
}

const warned = globalThis as unknown as { fdeSimShadowedLocal?: Set<string> };

/** Scenario folders from both roots: real directories (not symlinks) with a valid id. */
export async function listScenarioIds(): Promise<string[]> {
  const repo = await scenarioIdsIn(scenariosRoot());
  const local = await scenarioIdsIn(localScenariosRoot());
  warned.fdeSimShadowedLocal ??= new Set();
  for (const id of local.filter((x) => repo.includes(x))) {
    if (warned.fdeSimShadowedLocal.has(id)) continue;
    warned.fdeSimShadowedLocal.add(id);
    log.warn({ scenario: id }, "a local scenario has the same id as a repo scenario; ignoring it");
  }
  return [...new Set([...repo, ...local])].sort();
}

export class ScenarioLoadError extends Error {}

export async function loadScenario(id: string): Promise<Scenario> {
  const raw = await readRegularJsonIfExists(path.join(scenarioDir(id), "scenario.json")).catch(
    (error: Error) => {
      // An OS error's message holds the absolute path; the code alone says what went wrong.
      const reason = (error as NodeJS.ErrnoException).code ?? error.message;
      throw new ScenarioLoadError(`scenario.json can't be read: ${reason}`);
    }
  );
  if (raw === null) throw new ScenarioLoadError("scenario.json is missing");
  const parsed = ScenarioSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ScenarioLoadError(
      `scenario.json: ${issue?.path.join(".") || "root"}: ${issue?.message}`
    );
  }
  return parsed.data;
}

export async function loadAnswerKey(id: string): Promise<AnswerKey> {
  const raw = await readRegularJsonIfExists(path.join(scenarioDir(id), "answer_key.json"));
  if (raw === null) throw new ScenarioLoadError("answer_key.json is missing");
  const parsed = AnswerKeySchema.safeParse(raw);
  if (!parsed.success)
    throw new ScenarioLoadError(`answer_key.json is invalid: ${parsed.error.issues[0]?.message}`);
  return parsed.data;
}

/**
 * A scenario's `data/` folder, refused when it or the scenario folder is a symlink, so a shared
 * scenario can't point reads, deletes or writes at another folder. Null when it doesn't exist.
 */
async function realDataDir(id: string): Promise<string | null> {
  const root = scenarioDir(id);
  const dir = path.join(root, "data");
  for (const p of [root, dir]) {
    const stat = await lstat(p).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (stat === null) return p === dir ? null : dir;
    if (!stat.isDirectory())
      throw new ScenarioLoadError(`${path.basename(p)} must be a real folder, not a link`);
  }
  return dir;
}

export async function readDataFiles(id: string): Promise<Array<{ name: string; content: string }>> {
  const dir = await realDataDir(id);
  if (dir === null) return [];
  const names = (await readdir(dir).catch(() => [])).filter((n) => DATA_FILE_RE.test(n)).sort();
  const files = [];
  for (const name of names) {
    if (!(await lstat(path.join(dir, name))).isFile()) continue;
    const content = await readRegularFile(path.join(dir, name), MAX_DATA_FILE_BYTES).catch(
      (error: Error) => {
        throw new ScenarioLoadError(error.message);
      }
    );
    files.push({ name, content });
  }
  return files;
}

/** Replaces a scenario's data/*.csv with freshly generated files (rebuild mode only). */
export async function replaceDataFiles(
  id: string,
  files: Array<{ name: string; content: Buffer }>
) {
  // Writes replace links instead of following them (temp file, then rename), and only regular
  // CSV files are removed, so a scenario can't aim these at files outside its folder.
  const dir = (await realDataDir(id)) ?? path.join(scenarioDir(id), "data");
  for (const name of await readdir(dir).catch(() => [])) {
    if (!name.endsWith(".csv")) continue;
    const target = path.join(dir, name);
    const stat = await lstat(target);
    if (stat.isFile() || stat.isSymbolicLink()) await rm(target);
  }
  await mkdir(dir, { recursive: true });
  for (const file of files) {
    if (!DATA_FILE_RE.test(file.name))
      throw new ScenarioLoadError(`bad data file name: ${file.name}`);
    await writeFileAtomic(path.join(dir, file.name), file.content);
  }
}

export async function writeAnswerKey(id: string, key: AnswerKey) {
  await realDataDir(id);
  await writeFileAtomic(
    path.join(scenarioDir(id), "answer_key.json"),
    `${JSON.stringify(key, null, 2)}\n`
  );
}

// ─── Seed manifest ────────────────────────────────────────────────────────────

const ManifestSchema = z.object({
  seeds: z.array(z.object({ id: z.string(), hash: z.string() })),
});

export class ManifestError extends Error {}

/**
 * The seed manifest. A malformed manifest throws in strict mode (the CLI and CI); the app
 * logs it and treats every scenario as a non-seed, so the Scenarios page still loads.
 */
export async function loadSeedManifest(
  options: { strict?: boolean } = {}
): Promise<Map<string, string>> {
  try {
    const raw = await readJsonIfExists(path.join(scenariosRoot(), SEED_MANIFEST));
    if (raw === null) return new Map();
    const parsed = ManifestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ManifestError(
        `${SEED_MANIFEST} is invalid: ${parsed.error.issues[0]?.message ?? ""}`
      );
    }
    return new Map(parsed.data.seeds.map((s) => [s.id, s.hash]));
  } catch (error) {
    if (options.strict) throw error;
    log.error(
      { err: error },
      "couldn't read the seed manifest; treating every scenario as a non-seed"
    );
    return new Map();
  }
}

// ─── App-recorded trust state ─────────────────────────────────────────────────
// Written only by the app, under data/state. Nothing in a scenario folder can mark
// itself validated or verified. Each record applies to one content hash.

const ValidationRecordSchema = z.object({
  hash: z.string(),
  runnerVersion: z.string(),
  result: z.enum(["passed", "failed"]),
  mode: z.enum(["strict", "rebuild"]),
  errors: z.array(z.string()),
  at: z.string(),
});
export type ValidationRecord = z.infer<typeof ValidationRecordSchema>;

const StateSchema = z.object({
  schemaVersion: z.literal(1),
  validation: ValidationRecordSchema.nullable(),
  review: z.object({ hash: z.string(), status: z.literal("verified"), at: z.string() }).nullable(),
});
type ScenarioState = z.infer<typeof StateSchema>;

function statePath(id: string) {
  if (!SCENARIO_ID_RE.test(id)) throw new Error(`invalid scenario id: ${id}`);
  return path.join(env.FDE_SIM_DATA_DIR, "state", "scenarios", `${id}.json`);
}

async function loadState(id: string): Promise<ScenarioState> {
  const raw = await readJsonIfExists(statePath(id));
  const parsed = StateSchema.safeParse(raw);
  return parsed.success ? parsed.data : { schemaVersion: 1, validation: null, review: null };
}

export async function recordValidation(id: string, record: ValidationRecord) {
  const state = await loadState(id);
  await writeJsonAtomic(statePath(id), { ...state, validation: record });
}

export async function recordVerified(id: string, hash: string) {
  const state = await loadState(id);
  await writeJsonAtomic(statePath(id), {
    ...state,
    review: { hash, status: "verified", at: new Date().toISOString() },
  });
}

export type SeedStatus = "seed" | "modified-seed" | "not-seed";

export interface ScenarioStatus {
  id: string;
  /** From scenarios.local/: never a seed, and trusted like one because the user wrote it. */
  local: boolean;
  hash: string;
  seed: SeedStatus;
  review: "verified" | "unverified";
  /** The validation result for the current hash and runner version, or null if not validated yet. */
  validation: ValidationRecord | null;
  playable: boolean;
  loadError: string | null;
}

export async function scenarioStatus(
  id: string,
  manifest?: Map<string, string>
): Promise<ScenarioStatus> {
  const seeds = manifest ?? (await loadSeedManifest());
  const local = scenarioSource(id) === "local";
  const hash = await contentHash(scenarioDir(id));
  const state = await loadState(id);
  const seedHash = local ? undefined : seeds.get(id);
  const seed: SeedStatus =
    seedHash === undefined ? "not-seed" : seedHash === hash ? "seed" : "modified-seed";
  const review =
    local || seed === "seed" || state.review?.hash === hash ? "verified" : "unverified";
  const validation =
    state.validation &&
    state.validation.hash === hash &&
    state.validation.runnerVersion === RUNNER_VERSION
      ? state.validation
      : null;
  let loadError: string | null = null;
  try {
    await loadScenario(id);
  } catch (error) {
    loadError = (error as Error).message;
  }
  return {
    id,
    local,
    hash,
    seed,
    review,
    validation,
    playable: loadError === null && validation?.result === "passed",
    loadError,
  };
}

// ─── Public view ──────────────────────────────────────────────────────────────
// Only these fields ever reach the browser. Hidden facts, the "don't know" list,
// the answer key, the tool's test cases, rubric weights and solution code never do.

export type PublicScenario = Pick<
  Scenario,
  "title" | "domain" | "difficulty" | "track" | "summary" | "brief" | "steps" | "files" | "timers"
> & {
  id: string;
  persona: Pick<Scenario["persona"], "name" | "title" | "company">;
  tool: PublicTool;
};

export function toPublicScenario(id: string, s: Scenario): PublicScenario {
  return {
    id,
    title: s.title,
    domain: s.domain,
    difficulty: s.difficulty,
    track: s.track,
    summary: s.summary,
    persona: { name: s.persona.name, title: s.persona.title, company: s.persona.company },
    brief: s.brief,
    steps: s.steps,
    files: s.files,
    timers: s.timers,
    tool: toPublicTool(s.tool),
  };
}

export interface DataPreview {
  name: string;
  columns: string[];
  rowCount: number;
  rows: string[][];
}

/** Enough to show every row of a typical extract, as these assessments let you scroll the file. */
export const PREVIEW_ROWS = 2000;

export async function dataPreviews(id: string): Promise<DataPreview[]> {
  return (await readDataFiles(id)).map(({ name, content }) => {
    const parsed = parseCsv(content);
    return {
      name: name.replace(/\.csv$/, ""),
      columns: parsed.header,
      rowCount: parsed.rows.length,
      rows: parsed.rows.slice(0, PREVIEW_ROWS),
    };
  });
}
