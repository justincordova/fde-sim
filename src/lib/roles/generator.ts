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
  solutionToolPy: z.string(),
});
export type GeneratedScenario = z.infer<typeof GeneratedScenarioSchema>;

export interface GeneratorRequest {
  domain: string | null;
  difficulty: "easy" | "medium" | "hard" | null;
  theme: string | null;
}

const FORMAT = `
## What you produce

Four files for one practice scenario, plus an id:
- id: lowercase words joined by hyphens, at most 50 characters, e.g. "expense-report-policy-breaches".
- scenarioJson: the full scenario.json as a JSON string.
- generateDataPy: generate_data.py, which writes the messy input CSVs.
- solutionPy: solution.py, which prints the answer-key facts.
- solutionToolPy: solution_tool.py, the reference implementation of the Part 2 tool function.

## The exercise

A consultant gets a short brief from a non-technical client (Part 1, ~15 minutes): they read it, ask the client questions, count things with a data assistant, write a plan and a note. Then (Part 2, ~30 minutes) they build ONE tool of a FastMCP server: they get a server.py skeleton with the tool's signature, docstring and numbered TODO comments, fill in the function, check it with sample tests, and are scored on hidden tests. It must be solvable in that time by a competent analyst with AI help.

## scenario.json

Follow the example's structure exactly (schemaVersion 2, every field present):
- title (≤120 chars), domain (≤60), difficulty (easy|medium|hard), summary (≤300).
- track: always "assessment" (a full-length scenario like the real test; "practice" is only for the hand-written warm-ups).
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
- tool: the Part 2 tool.
  - server: the FastMCP server name, lowercase words joined by hyphens (e.g. "duplicate-checker").
  - name: the function name in snake_case (e.g. "find_duplicate_payments").
  - params: one per input, { name, file }. The function gets each as a list of dicts of strings, one per row of data/<file>.csv (like csv.DictReader).
  - docstring: what the tool returns, with the exact shape and ORDER (e.g. 'Returns {"groups": [[payment_id, ...], ...]}: each group sorted by payment_id, groups sorted by their first id.'). Prefer small results: ids, counts, rounded totals. Never return the input rows.
  - todos: 3 to 5 one-line steps, in order, that build the function (read and clean, apply each client rule, assemble the result).
  - cases: test cases, { name (lower_snake_case), sample (true for samples, omit for hidden), rows }. rows maps EVERY param to a list of ids (values of the file's FIRST column; every row with that value is passed) or "all".
    - At least 2 sample cases: small (a handful of ids, at most 100 rows in total), handpicked, one of them showing a trap.
    - At least 4 hidden cases: the whole extract ("all" for every param), plus one small case per hidden fact that fails unless that fact's rule is applied.
    - No hidden case may pick exactly the same rows as a sample case.
- rubricWeights: problem_breakdown, client_questions, coach_questions, checking_work, client_note, hidden_tests (numbers; the example's weights are a good default).

## Python rules (all three scripts)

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
- Prints, as the LAST line of stdout, json.dumps({"facts": [...]}) where each fact is {"name", "value", "unit" (count|usd|percent|days|ratio), "tolerance"}. Include the key findings (the ones hidden facts affect) plus context facts: row counts per file, distinct key counts, blank counts in important columns, and totals of money columns. Use plain Python int/float values, rounded (money to cents).

solution_tool.py:
- A plain module that defines the tool function: same name and params as tool, each param a list of dicts of strings. No FastMCP import, no load_csv: it only uses its arguments.
- Applies every hidden fact's rule and returns exactly the shape and order the docstring states, as plain JSON values (dicts, lists, str, int, float rounded, bool, None).
- Deterministic, and must not return {} for any case.
`;

async function readExample(file: string): Promise<string> {
  return readFile(path.join(/*turbopackIgnore: true*/ scenarioDir(EXAMPLE_SCENARIO), file), "utf8");
}

export async function generatorPrompt(request: GeneratorRequest, existingTitles: string[]) {
  const [scenarioJson, generateDataPy, solutionPy, solutionToolPy] = await Promise.all([
    readExample("scenario.json"),
    readExample("generate_data.py"),
    readExample("solution.py"),
    readExample("solution_tool.py"),
  ]);
  const system = [
    "You write realistic practice scenarios for consultants learning to solve messy client data problems with AI help.",
    FORMAT,
    "## A complete, validated example",
    `scenario.json:\n\`\`\`json\n${scenarioJson}\n\`\`\``,
    `generate_data.py:\n\`\`\`python\n${generateDataPy}\n\`\`\``,
    `solution.py:\n\`\`\`python\n${solutionPy}\n\`\`\``,
    `solution_tool.py:\n\`\`\`python\n${solutionToolPy}\n\`\`\``,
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
      content: `Validation failed:\n${input.errors.map((e) => `- ${e}`).join("\n")}\n\nFix every problem and return all four files again, complete, with the same id.`,
    },
  ];
  return chatJson(
    { role: "generator", assignment: input.assignment, system: input.system, messages },
    "generated_scenario",
    GeneratedScenarioSchema
  );
}
