import "server-only";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ConfigError, loadRoleConfig } from "@/lib/config/store";
import { childLogger } from "@/lib/logger";
import type { ChatMessage } from "@/lib/providers";
import {
  type GeneratedScenario,
  type GeneratorRequest,
  generateScenario,
  repairScenario,
} from "@/lib/roles/generator";
import { SCENARIO_ID_RE } from "../../../shared/runner.ts";
import { markGenerating, unmarkGenerating } from "./queue";
import { listScenarioIds, loadScenario, scenarioDir } from "./store";
import { InfraUnavailable, validateScenario } from "./validate";

const log = childLogger("generator");
/** Docker Desktop and OrbStack can serve a stale view of new bind-mounted files for about a second. */
const SETTLE_MS = 1500;
const MAX_ID_LENGTH = 50;

export type GeneratorStage = "writing" | "validating" | "repairing" | "revalidating";

export interface GeneratorJob {
  request: GeneratorRequest;
  status: "running" | "done" | "failed";
  /** The last step reached. */
  stage: GeneratorStage;
  scenarioId: string | null;
  startedAt: string;
  finishedAt: string | null;
  /** The final validation result, when validation ran. */
  result: "passed" | "failed" | null;
  /** Validation errors from the last attempt. */
  errors: string[];
  /** Why the job stopped early (AI or Docker unavailable). */
  error: string | null;
}

export class GeneratorBusy extends Error {}

const state = globalThis as unknown as { fdeSimGeneratorJob?: GeneratorJob };

export function generatorJob(): GeneratorJob | null {
  return state.fdeSimGeneratorJob ?? null;
}

export function slugify(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_ID_LENGTH)
    .replace(/-+$/, "");
  return SCENARIO_ID_RE.test(slug) ? slug : "generated-scenario";
}

async function exists(p: string) {
  return access(p).then(
    () => true,
    () => false
  );
}

async function uniqueId(raw: string): Promise<string> {
  const base = slugify(raw);
  for (let n = 1; n < 100; n++) {
    const id = n === 1 ? base : `${base.slice(0, MAX_ID_LENGTH - 3)}-${n}`;
    if (!(await exists(scenarioDir(id)))) return id;
  }
  throw new Error("Couldn't find a free scenario id.");
}

const withNewline = (s: string) => (s.endsWith("\n") ? s : `${s}\n`);

/** The model's scenario.json, pretty-printed. Generated scenarios are always assessments. */
export function draftScenarioJson(raw: string): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    const json =
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? { ...parsed, track: "assessment" }
        : parsed;
    return `${JSON.stringify(json, null, 2)}\n`;
  } catch {
    // Written as-is, so validation reports the parse error and a person can fix it by hand.
    return withNewline(raw);
  }
}

/** Writes the model's four files. Rebuild-mode validation then writes data/ and answer_key.json. */
async function writeDraft(id: string, files: GeneratedScenario) {
  const dir = scenarioDir(id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "scenario.json"), draftScenarioJson(files.scenarioJson));
  await writeFile(path.join(dir, "generate_data.py"), withNewline(files.generateDataPy));
  await writeFile(path.join(dir, "solution.py"), withNewline(files.solutionPy));
  await writeFile(path.join(dir, "solution_tool.py"), withNewline(files.solutionToolPy));
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
}

function update(patch: Partial<GeneratorJob>) {
  if (state.fdeSimGeneratorJob)
    state.fdeSimGeneratorJob = { ...state.fdeSimGeneratorJob, ...patch };
}

async function existingTitles(): Promise<string[]> {
  const titles: string[] = [];
  for (const id of await listScenarioIds()) {
    const scenario = await loadScenario(id).catch(() => null);
    if (scenario) titles.push(scenario.title);
  }
  return titles;
}

async function run(request: GeneratorRequest) {
  const config = await loadRoleConfig();
  if (!config)
    throw new ConfigError("No AI provider is configured yet. Open Settings to set one up.");
  const assignment = config.roles.generator;

  const first = await generateScenario({
    request,
    existingTitles: await existingTitles(),
    assignment,
  });
  const id = await uniqueId(first.data.id);
  markGenerating(id);
  try {
    update({ scenarioId: id, stage: "validating" });
    await writeDraft(id, first.data);
    let record = await validateScenario(id, { mode: "rebuild" });

    if (record.result === "failed") {
      update({ stage: "repairing", errors: record.errors });
      const messages: ChatMessage[] = first.messages;
      const repaired = await repairScenario({
        system: first.system,
        messages,
        previous: first.data,
        errors: record.errors,
        assignment,
      });
      update({ stage: "revalidating" });
      await writeDraft(id, repaired.data);
      record = await validateScenario(id, { mode: "rebuild" });
    }
    update({
      status: "done",
      result: record.result,
      errors: record.errors,
      finishedAt: new Date().toISOString(),
    });
    log.info({ scenario: id, result: record.result }, "scenario generated");
  } finally {
    unmarkGenerating(id);
  }
}

/** Starts generating a scenario in the background. Only one generation runs at a time. */
export function startGeneration(request: GeneratorRequest): GeneratorJob {
  const current = state.fdeSimGeneratorJob;
  if (current?.status === "running") {
    throw new GeneratorBusy("A scenario is already being generated.");
  }
  const job: GeneratorJob = {
    request,
    status: "running",
    stage: "writing",
    scenarioId: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    result: null,
    errors: [],
    error: null,
  };
  state.fdeSimGeneratorJob = job;
  run(request).catch((error: Error) => {
    log.error({ err: error }, "scenario generation failed");
    const message =
      error instanceof InfraUnavailable
        ? `Docker isn't available, so the scenario couldn't be validated yet. It will be validated once Docker is back. (${error.message})`
        : error.message;
    update({ status: "failed", error: message, finishedAt: new Date().toISOString() });
  });
  return job;
}
