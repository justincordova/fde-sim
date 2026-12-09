import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod/v4";
import type { RoleAssignment } from "@/lib/config/schema";
import { type ChatMessage, chatJson } from "@/lib/providers";
import { scenarioDir } from "@/lib/scenarios/store";
import { UNTRUSTED_RULE, untrusted } from "./untrusted";

/** The seed shown to the model as a complete, validated example. */
export const EXAMPLE_SCENARIO = "duplicate-invoice-payments";

export const GeneratedScenarioSchema = z.object({
  id: z.string(),
  scenarioJson: z.string(),
  generateDataPy: z.string(),
  solutionPy: z.string(),
});
export type GeneratedScenario = z.infer<typeof GeneratedScenarioSchema>;

export interface GeneratorRequest {
  domain: string | null;
  difficulty: "easy" | "medium" | "hard" | null;
  theme: string | null;
}

const FORMAT = `
## What you produce

Three files for one practice scenario, plus an id:
- id: lowercase words joined by hyphens, at most 50 characters, e.g. "expense-report-policy-breaches".
- scenarioJson: the full scenario.json as a JSON string.
- generateDataPy: generate_data.py, which writes the messy input CSVs.
- solutionPy: solution.py, the reference solution.

## The exercise

A consultant gets a short brief from a non-technical client (Part 1, ~15 minutes): they read it, ask the client questions, count things with a data assistant, write a plan and a note. Then (Part 2, ~30 minutes) they build a Python tool that reads the CSVs and writes output/result.csv. It must be solvable in that time by a competent analyst with AI help.

## scenario.json

Follow the example's structure exactly (schemaVersion 1, every field present):
- title (≤120 chars), domain (≤60), difficulty (easy|medium|hard), summary (≤300).
- persona: name, title, company, style (how they talk; non-technical).
- brief: the client's message in their own words. It describes what they need, not the exact columns.
- steps: read, ask, count, plan, note, part2. One or two sentences each, specific to this scenario.
- files: one entry per CSV, name in lower_snake_case without .csv, plus a description.
- hiddenFacts: 2 to 4 business rules the client knows but didn't write in the brief. Each has:
  - id (lower_snake_case), content (what the client says when asked, in their voice),
  - revealCondition (what a consultant must specifically ask about to earn it; generic questions must not qualify),
  - affects: the answer-key fact names this rule changes. Each listed fact MUST really change when the rule is ignored.
- dontKnow: 3 to 6 things the client doesn't know.
- lateMessage (optional): { atMinute, content }, a short message the client sends unprompted partway through Part 1 (e.g. minute 8 of 15) that changes or adds a rule.
- exampleOutput (optional): a few lines showing the result the client expects, which they share when asked for an example.
- timers: { part1Minutes: 15, part2Minutes: 30 } unless the scenario clearly needs different.
- outputContract: mode "row-set" (one key per flagged row) or "group" (rows that belong together share a groupColumn label), keyColumns (name, meaning, type string|number), groupColumn (null for row-set), valueColumns ([] or columns with type and tolerance), description.
- rubricWeights: client_questioning, verification, plan_concreteness, note_clarity, code_correctness, time_management (numbers; the example's weights are a good default).

## Python rules (both scripts)

They run in a sandbox that checks the code first:
- Allowed imports only: pandas, numpy, math, statistics, re, datetime, json, collections, itertools, functools, operator, random, decimal, fractions, string, difflib, unicodedata, textwrap.
- Never use open(), eval, exec, getattr/setattr, globals, input, or any attribute starting with "_". Never call pandas read_* or to_csv/to_excel/to_json etc. (to_datetime, to_numeric, to_dict, to_list, to_string are fine).
- Predefined names: DATA_DIR, OUTPUT_DIR, NAIVE (a hidden fact id or None), load_csv(name) → DataFrame of strings, write_csv(df, name, target="data"|"output").

generate_data.py:
- Deterministic: one seeded generator (random.Random(<seed>) or numpy default_rng(<seed>)), consumed in a fixed order. Two runs must write byte-identical files.
- Write every CSV listed in files with write_csv(df, name). Each has at most a few thousand rows.
- Realistic mess that matters: inconsistent formats, stray whitespace, case differences, blanks, near-duplicates, plus the patterns each hidden fact describes. Format numbers as strings yourself (money to 2 decimals) so output is identical on every machine.

solution.py:
- Reads with load_csv (every value is a string; blank means empty or whitespace-only) and applies every hidden fact's rule.
- When NAIVE equals a hidden fact's id, skip that rule only (e.g. \`if NAIVE != "voided_payments": ...\`).
- Writes the answer with write_csv(result, "result", target="output"), matching the outputContract exactly.
- Prints, as the LAST line of stdout, json.dumps({"facts": [...]}) where each fact is {"name", "value", "unit" (count|usd|percent|days|ratio), "tolerance"}. Include the key findings (the ones hidden facts affect) plus context facts: row counts per file, distinct key counts, blank counts in important columns, and totals of money columns. Use plain Python int/float values, rounded (money to cents).
`;

async function readExample(file: string): Promise<string> {
  return readFile(path.join(/*turbopackIgnore: true*/ scenarioDir(EXAMPLE_SCENARIO), file), "utf8");
}

export async function generatorPrompt(request: GeneratorRequest, existingTitles: string[]) {
  const [scenarioJson, generateDataPy, solutionPy] = await Promise.all([
    readExample("scenario.json"),
    readExample("generate_data.py"),
    readExample("solution.py"),
  ]);
  const system = [
    "You write realistic practice scenarios for consultants learning to solve messy client data problems with AI help.",
    FORMAT,
    "## A complete, validated example",
    `scenario.json:\n\`\`\`json\n${scenarioJson}\n\`\`\``,
    `generate_data.py:\n\`\`\`python\n${generateDataPy}\n\`\`\``,
    `solution.py:\n\`\`\`python\n${solutionPy}\n\`\`\``,
    "",
    "Write a NEW scenario, not a variation of the example. Make the hidden facts the kind of thing only someone inside the business would know, and make sure skipping each one gives a clearly different answer.",
    UNTRUSTED_RULE,
  ].join("\n");
  const wishes = [
    `Domain: ${request.domain || "your choice (finance and operations work well: AP, AR, payroll, expenses, inventory, procurement, revenue, reconciliations)"}`,
    `Difficulty: ${request.difficulty ?? "medium"}`,
    request.theme
      ? `Theme or situation: ${untrusted("theme", request.theme)}`
      : "Theme: your choice.",
    existingTitles.length > 0
      ? `Scenarios that already exist (don't repeat them): ${existingTitles.join("; ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { system, messages: [{ role: "user" as const, content: wishes }] };
}

export async function generateScenario(input: {
  request: GeneratorRequest;
  existingTitles: string[];
  assignment: RoleAssignment;
}) {
  const prompt = await generatorPrompt(input.request, input.existingTitles);
  const { data, result } = await chatJson(
    { role: "generator", assignment: input.assignment, ...prompt },
    "generated_scenario",
    GeneratedScenarioSchema
  );
  return { data, result, messages: prompt.messages, system: prompt.system };
}

/** One repair attempt: the model sees its own files and the validation errors. */
export async function repairScenario(input: {
  system: string;
  messages: ChatMessage[];
  previous: GeneratedScenario;
  errors: string[];
  assignment: RoleAssignment;
}) {
  const messages: ChatMessage[] = [
    ...input.messages,
    { role: "assistant", content: JSON.stringify(input.previous) },
    {
      role: "user",
      content: `Validation failed:\n${input.errors.map((e) => `- ${e}`).join("\n")}\n\nFix every problem and return all three files again, complete, with the same id.`,
    },
  ];
  return chatJson(
    { role: "generator", assignment: input.assignment, system: input.system, messages },
    "generated_scenario",
    GeneratedScenarioSchema
  );
}
