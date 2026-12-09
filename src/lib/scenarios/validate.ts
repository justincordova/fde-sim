import "server-only";
import { compareCsvValues } from "@/lib/csv";
import { type ExecutorClient, ExecutorError, getExecutor } from "@/lib/executor";
import { compareOutput } from "@/lib/grading/output-compare";
import { childLogger } from "@/lib/logger";
import { RUNNER_VERSION, type RunOutputFile, type RunResult } from "../../../shared/runner.ts";
import { contentHash, inputsHash } from "./hash";
import { ANSWER_KEY_VERSION, type AnswerFact, type Scenario, SolutionOutputSchema } from "./schema";
import {
  loadAnswerKey,
  loadScenario,
  readDataFiles,
  recordValidation,
  replaceDataFiles,
  scenarioDir,
  scenarioStatus,
  type ValidationRecord,
  writeAnswerKey,
} from "./store";

const log = childLogger("validation");

export type ValidationMode = "strict" | "rebuild";

/** Docker, the runner or the executor isn't available. Nothing is recorded; validation is retried later. */
export class InfraUnavailable extends Error {}

/** The scenario's files changed while it was being validated. Nothing is recorded. */
export class ChangedDuringValidation extends Error {}

/** A failure caused by the scenario itself. Collected and recorded as `failed`. */
class ScenarioProblem extends Error {}

export function parseSolutionFacts(stdout: string): AnswerFact[] {
  const last = stdout.trim().split("\n").at(-1) ?? "";
  let json: unknown;
  try {
    json = JSON.parse(last);
  } catch {
    throw new ScenarioProblem(
      "solution.py must print its facts as JSON on the last line of stdout"
    );
  }
  const parsed = SolutionOutputSchema.safeParse(json);
  if (!parsed.success) {
    throw new ScenarioProblem(
      `solution.py facts are invalid: ${parsed.error.issues[0]?.message ?? ""}`
    );
  }
  const names = parsed.data.facts.map((f) => f.name);
  const repeated = names.filter((n, i) => names.indexOf(n) !== i);
  if (repeated.length > 0)
    throw new ScenarioProblem(`solution.py repeats facts: ${repeated.join(", ")}`);
  return parsed.data.facts;
}

/** Compares facts value by value within each expected fact's tolerance. */
export function compareFacts(expected: AnswerFact[], actual: AnswerFact[]): string[] {
  const problems: string[] = [];
  const byName = new Map(actual.map((f) => [f.name, f]));
  for (const fact of expected) {
    const other = byName.get(fact.name);
    if (!other) problems.push(`fact ${fact.name} is missing`);
    else if (other.unit !== fact.unit)
      problems.push(`fact ${fact.name}: unit ${other.unit}, expected ${fact.unit}`);
    else if (Math.abs(other.value - fact.value) > fact.tolerance + 1e-9) {
      problems.push(`fact ${fact.name}: ${other.value}, expected ${fact.value}`);
    }
  }
  for (const fact of actual)
    if (!expected.some((e) => e.name === fact.name)) problems.push(`unexpected fact ${fact.name}`);
  return problems;
}

function decode(file: RunOutputFile): Buffer {
  return Buffer.from(file.contentBase64, "base64");
}

function describeFailure(label: string, result: RunResult): string {
  if (result.killReason === "timeout") return `${label} timed out`;
  if (result.killReason === "disk" || result.outputTooLarge)
    return `${label} wrote too much output`;
  const stderr = result.stderr.trim().split("\n").slice(-6).join("\n");
  return `${label} failed (exit ${result.exitCode}): ${stderr || "no error output"}`;
}

interface Runner {
  generate(): Promise<RunResult>;
  solution(naiveFactId?: string): Promise<RunResult>;
}

function makeRunner(executor: ExecutorClient, id: string): Runner {
  const call = async (request: Parameters<ExecutorClient["run"]>[0]) => {
    try {
      return await executor.run(request);
    } catch (error) {
      if (error instanceof ExecutorError && error.isInfra)
        throw new InfraUnavailable(error.message);
      if (error instanceof ExecutorError) throw new ScenarioProblem(error.message);
      throw error;
    }
  };
  const sessionId = `validate-${id}`;
  return {
    generate: () => call({ type: "generate", sessionId, scenarioId: id }),
    solution: (naiveFactId) => call({ type: "solution", sessionId, scenarioId: id, naiveFactId }),
  };
}

function dataOutputs(result: RunResult): Array<{ name: string; content: Buffer }> {
  return result.outputs
    .filter((o) => /^data\/[a-z0-9][a-z0-9_]{0,63}\.csv$/.test(o.path))
    .map((o) => ({ name: o.path.slice("data/".length), content: decode(o) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function runChecks(
  id: string,
  scenario: Scenario,
  mode: ValidationMode,
  runner: Runner,
  errors: string[]
) {
  const scenarioFiles = new Set(scenario.files.map((f) => `${f.name}.csv`));

  // Determinism: two generate runs must produce byte-identical data.
  const [first, second] = [await runner.generate(), await runner.generate()];
  if (first.exitCode !== 0) throw new ScenarioProblem(describeFailure("generate_data.py", first));
  if (second.exitCode !== 0)
    throw new ScenarioProblem(describeFailure("generate_data.py (second run)", second));
  const generated = dataOutputs(first);
  const again = dataOutputs(second);
  if (generated.length === 0) throw new ScenarioProblem("generate_data.py wrote no CSV files");
  const sameRuns =
    generated.length === again.length &&
    generated.every(
      (f, i) => f.name === again[i]?.name && f.content.equals(again[i]?.content ?? Buffer.alloc(0))
    );
  if (!sameRuns)
    errors.push("generate_data.py isn't deterministic: two runs produced different data");
  const generatedNames = generated.map((f) => f.name);
  for (const name of scenarioFiles)
    if (!generatedNames.includes(name)) errors.push(`generate_data.py didn't write ${name}`);

  if (mode === "strict") {
    const committed = await readDataFiles(id);
    const committedNames = committed.map((f) => f.name).join(", ");
    if (committedNames !== generatedNames.join(", ")) {
      errors.push(
        `data files differ: committed [${committedNames}], generated [${generatedNames.join(", ")}]`
      );
    } else {
      for (const file of committed) {
        const fresh = generated.find((g) => g.name === file.name)?.content.toString("utf8") ?? "";
        errors.push(...compareCsvValues(file.content, fresh, `data/${file.name}`));
      }
    }
  } else {
    await replaceDataFiles(id, generated);
  }

  const honest = await runner.solution();
  if (honest.exitCode !== 0) throw new ScenarioProblem(describeFailure("solution.py", honest));
  const facts = parseSolutionFacts(honest.stdout);
  const resultFile = honest.outputs.find((o) => o.path === "output/result.csv");
  if (!resultFile) throw new ScenarioProblem("solution.py didn't write output/result.csv");
  const resultCsv = decode(resultFile).toString("utf8");

  try {
    compareOutput(resultCsv, resultCsv, scenario.outputContract);
  } catch (error) {
    errors.push(
      `solution.py output doesn't follow the output contract: ${(error as Error).message}`
    );
  }

  if (mode === "strict") {
    const key = await loadAnswerKey(id);
    errors.push(...compareFacts(key.facts, facts).map((p) => `answer key: ${p}`));
    try {
      const comparison = compareOutput(key.expectedOutputCsv, resultCsv, scenario.outputContract);
      if (comparison.error || comparison.scores.f1 < 1) {
        errors.push(
          `solution.py output doesn't match the committed expected output (F1 ${comparison.scores.f1.toFixed(3)})`
        );
      }
    } catch (error) {
      errors.push(`expected output: ${(error as Error).message}`);
    }
  } else {
    await writeAnswerKey(id, {
      schemaVersion: ANSWER_KEY_VERSION,
      facts,
      expectedOutputCsv: resultCsv,
    });
  }

  // Every hidden fact must change each answer-key fact it claims to affect.
  const factNames = new Set(facts.map((f) => f.name));
  const naiveRuns = await Promise.all(
    scenario.hiddenFacts.map(async (hidden) => ({
      hidden,
      result: await runner.solution(hidden.id),
    }))
  );
  for (const { hidden, result } of naiveRuns) {
    const unknown = hidden.affects.filter((name) => !factNames.has(name));
    if (unknown.length > 0) {
      errors.push(`hidden fact ${hidden.id} affects unknown facts: ${unknown.join(", ")}`);
      continue;
    }
    if (result.exitCode !== 0) {
      errors.push(describeFailure(`solution.py with NAIVE=${hidden.id}`, result));
      continue;
    }
    let naiveFacts: AnswerFact[];
    try {
      naiveFacts = parseSolutionFacts(result.stdout);
    } catch (error) {
      errors.push(`NAIVE=${hidden.id}: ${(error as Error).message}`);
      continue;
    }
    for (const name of hidden.affects) {
      const honestFact = facts.find((f) => f.name === name) as AnswerFact;
      const naiveFact = naiveFacts.find((f) => f.name === name);
      if (!naiveFact) {
        errors.push(`solution.py with NAIVE=${hidden.id} didn't report ${name}`);
      } else if (Math.abs(naiveFact.value - honestFact.value) <= honestFact.tolerance + 1e-9) {
        errors.push(`hidden fact ${hidden.id} doesn't change ${name} (both ${honestFact.value})`);
      }
    }
  }
}

export interface ValidateOptions {
  /** Defaults to strict for seeds and verified scenarios, rebuild for the rest. */
  mode?: ValidationMode;
  executor?: ExecutorClient;
}

/**
 * Validates one scenario and records the result against its content hash and the runner
 * version. Throws InfraUnavailable (recording nothing) when Docker or the executor is down.
 */
export async function validateScenario(
  id: string,
  options: ValidateOptions = {}
): Promise<ValidationRecord> {
  const status = await scenarioStatus(id);
  const defaultMode: ValidationMode =
    status.seed !== "not-seed" || status.review === "verified" ? "strict" : "rebuild";
  const mode = options.mode ?? defaultMode;
  if (mode === "rebuild" && status.seed !== "not-seed") {
    throw new Error(
      `${id} is a seed scenario; rebuild mode never runs on seeds. Restore it with git checkout.`
    );
  }

  // Hashed before any run, so a record never covers content that wasn't the content checked.
  const dir = scenarioDir(id);
  const hashBefore = await contentHash(dir);
  const inputsBefore = await inputsHash(dir);
  const errors: string[] = [];
  const runner = makeRunner(options.executor ?? getExecutor(), id);
  try {
    const scenario = await loadScenario(id);
    await runChecks(id, scenario, mode, runner, errors);
  } catch (error) {
    if (error instanceof InfraUnavailable) throw error;
    errors.push((error as Error).message);
  }

  // Strict mode writes nothing, so the whole hash must be unchanged. Rebuild mode rewrites
  // data/ and answer_key.json, so only the authored inputs must be unchanged, and the record
  // uses the hash taken after the rebuild.
  const hashAfter = await contentHash(dir);
  const changed =
    mode === "strict" ? hashAfter !== hashBefore : (await inputsHash(dir)) !== inputsBefore;
  if (changed) {
    throw new ChangedDuringValidation(
      `${id} changed while it was being validated, so nothing was recorded. Validate it again.`
    );
  }
  const record: ValidationRecord = {
    hash: hashAfter,
    runnerVersion: RUNNER_VERSION,
    result: errors.length === 0 ? "passed" : "failed",
    mode,
    errors,
    at: new Date().toISOString(),
  };
  await recordValidation(id, record);
  log.info(
    { scenario: id, mode, result: record.result, errors: errors.length },
    "scenario validated"
  );
  return record;
}
