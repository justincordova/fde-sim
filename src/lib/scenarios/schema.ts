import { z } from "zod/v4";

export const SCENARIO_SCHEMA_VERSION = 2;

export const RUBRIC_DIMENSIONS = [
  "problem_breakdown",
  "client_questions",
  "coach_questions",
  "checking_work",
  "client_note",
  "hidden_tests",
] as const;
export type RubricDimension = (typeof RUBRIC_DIMENSIONS)[number];

/** The dimensions the grader model scores. `hidden_tests` is set by code from the pass rate. */
export const AI_DIMENSIONS = RUBRIC_DIMENSIONS.filter(
  (d): d is Exclude<RubricDimension, "hidden_tests"> => d !== "hidden_tests"
);
export type AiRubricDimension = Exclude<RubricDimension, "hidden_tests">;

/** Weights for scenarios written before the current rubric (older snapshots, local scenarios). */
export const DEFAULT_RUBRIC_WEIGHTS: Record<RubricDimension, number> = {
  problem_breakdown: 1,
  client_questions: 1,
  coach_questions: 1,
  checking_work: 1,
  client_note: 1,
  hidden_tests: 1.5,
};

export const FACT_UNITS = ["count", "usd", "percent", "days", "ratio"] as const;
export type FactUnit = (typeof FACT_UNITS)[number];

const Id = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/, "use lower_snake_case");

const PY_KEYWORDS = new Set(
  "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(
    " "
  )
);
const PyName = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/, "use a Python name")
  .refine((n) => !PY_KEYWORDS.has(n), "can't be a Python keyword");
const FileName = z.string().regex(/^[a-z0-9][a-z0-9_]{0,63}$/);
const OneLine = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((t) => !/[\r\n]/.test(t), "must be one line");

/** Which rows of a param's file a test case passes: ids matched against the first column, or every row. */
export const RowPickSchema = z.union([
  z.literal("all"),
  z.array(z.string().min(1).max(200)).min(1).max(200),
]);
export type RowPick = z.infer<typeof RowPickSchema>;

export const ToolCaseSchema = z.object({
  name: Id,
  /** Sample cases are shown to the candidate in tests/sample.json; the rest are hidden. */
  sample: z.boolean().optional(),
  rows: z.record(z.string(), RowPickSchema),
});
export type ToolCase = z.infer<typeof ToolCaseSchema>;

export const MIN_SAMPLE_CASES = 2;
export const MIN_HIDDEN_CASES = 4;

/** The Part 2 tool: one function of a FastMCP server, checked by sample and hidden tests. */
export const ToolSchema = z.object({
  /** The FastMCP server name: `FastMCP("<server>")`. */
  server: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "use lowercase words joined by hyphens"),
  /** The tool function's name. */
  name: PyName,
  /** One argument per param, each a list of dicts of strings read from data/<file>.csv. */
  params: z
    .array(z.object({ name: PyName, file: FileName }))
    .min(1)
    .max(5),
  /** What the tool returns, with the exact shape and order. */
  docstring: z
    .string()
    .min(1)
    .max(2000)
    .refine(
      (t) => !t.includes('"""') && !t.endsWith("\\"),
      "can't contain triple quotes or end with a backslash"
    ),
  todos: z.array(OneLine(200)).min(3).max(5),
  cases: z.array(ToolCaseSchema),
});
export type Tool = z.infer<typeof ToolSchema>;

/** A canonical form of a case's row selection, so the same rows in another order compare equal. */
export function rowsKey(rows: ToolCase["rows"]): string {
  const sorted = Object.keys(rows)
    .sort()
    .map((k) => {
      const pick = rows[k] as RowPick;
      return [k, pick === "all" ? "all" : [...new Set(pick)].sort()];
    });
  return JSON.stringify(sorted);
}

/** Cross-field rules for a tool: what a schema can't say on its own. */
export function toolProblems(tool: Tool, fileNames: string[]): string[] {
  const problems: string[] = [];
  const params = tool.params.map((p) => p.name);
  const repeated = (list: string[]) => [...new Set(list.filter((n, i) => list.indexOf(n) !== i))];
  for (const name of repeated(params)) problems.push(`param ${name} is listed twice`);
  for (const p of tool.params) {
    if (!fileNames.includes(p.file))
      problems.push(`param ${p.name} reads ${p.file}, which isn't in files`);
  }
  for (const name of repeated(tool.cases.map((c) => c.name)))
    problems.push(`case ${name} is listed twice`);
  for (const c of tool.cases) {
    const keys = Object.keys(c.rows);
    const missing = params.filter((p) => !keys.includes(p));
    const extra = keys.filter((k) => !params.includes(k));
    if (missing.length > 0) problems.push(`case ${c.name} has no rows for ${missing.join(", ")}`);
    if (extra.length > 0)
      problems.push(`case ${c.name} has rows for unknown params ${extra.join(", ")}`);
  }
  const samples = tool.cases.filter((c) => c.sample === true);
  const hidden = tool.cases.filter((c) => c.sample !== true);
  if (samples.length < MIN_SAMPLE_CASES)
    problems.push(`needs at least ${MIN_SAMPLE_CASES} sample cases, has ${samples.length}`);
  if (hidden.length < MIN_HIDDEN_CASES)
    problems.push(`needs at least ${MIN_HIDDEN_CASES} hidden cases, has ${hidden.length}`);
  const sampleKeys = new Map(samples.map((c) => [rowsKey(c.rows), c.name]));
  for (const c of hidden) {
    const same = sampleKeys.get(rowsKey(c.rows));
    if (same) problems.push(`hidden case ${c.name} is identical to sample case ${same}`);
  }
  return problems;
}

/**
 * Practice scenarios are short warm-ups; assessments are full-length, like the real test.
 * Optional in scenario.json, so older scenarios load as assessments.
 */
export const SCENARIO_TRACKS = ["practice", "assessment"] as const;
export type ScenarioTrack = (typeof SCENARIO_TRACKS)[number];

export const HiddenFactSchema = z.object({
  id: Id,
  content: z.string().min(1),
  revealCondition: z.string().min(1),
  affects: z.array(Id).min(1),
});
export type HiddenFact = z.infer<typeof HiddenFactSchema>;

export const ScenarioSchema = z
  .object({
    schemaVersion: z.literal(SCENARIO_SCHEMA_VERSION),
    title: z.string().min(1).max(120),
    domain: z.string().min(1).max(60),
    difficulty: z.enum(["easy", "medium", "hard"]),
    track: z.enum(SCENARIO_TRACKS).default("assessment"),
    summary: z.string().min(1).max(300),
    persona: z.object({
      name: z.string().min(1),
      title: z.string().min(1),
      company: z.string().min(1),
      style: z.string().min(1),
    }),
    brief: z.string().min(1),
    steps: z.object({
      read: z.string().min(1),
      ask: z.string().min(1),
      count: z.string().min(1),
      plan: z.string().min(1),
      note: z.string().min(1),
      part2: z.string().min(1),
    }),
    files: z
      .array(
        z.object({ name: z.string().regex(/^[a-z0-9][a-z0-9_]{0,63}$/), description: z.string() })
      )
      .min(1),
    hiddenFacts: z.array(HiddenFactSchema).min(1),
    dontKnow: z.array(z.string().min(1)),
    /** A message the client sends unprompted once Part 1 reaches `atMinute` (scenario clock). */
    lateMessage: z
      .object({ atMinute: z.number().positive(), content: z.string().min(1) })
      .optional(),
    /** What the client shows when asked for an example of the output they expect. */
    exampleOutput: z.string().min(1).optional(),
    timers: z.object({
      part1Minutes: z.number().int().min(1),
      part2Minutes: z.number().int().min(1),
    }),
    tool: ToolSchema,
    /** Missing dimensions get the default weight and old ones are dropped, so older scenarios still load. */
    rubricWeights: z.object(
      Object.fromEntries(
        RUBRIC_DIMENSIONS.map((d) => [d, z.number().min(0).default(DEFAULT_RUBRIC_WEIGHTS[d])])
      ) as Record<RubricDimension, z.ZodDefault<z.ZodNumber>>
    ),
  })
  .superRefine((s, ctx) => {
    for (const message of toolProblems(
      s.tool,
      s.files.map((f) => f.name)
    ))
      ctx.addIssue({ code: "custom", path: ["tool"], message });
    if (s.lateMessage && s.lateMessage.atMinute >= s.timers.part1Minutes) {
      ctx.addIssue({
        code: "custom",
        path: ["lateMessage", "atMinute"],
        message: `lateMessage.atMinute (${s.lateMessage.atMinute}) must be before the end of Part 1 (${s.timers.part1Minutes} min), or it's never sent`,
      });
    }
  });
export type Scenario = z.infer<typeof ScenarioSchema>;

export const AnswerFactSchema = z.object({
  name: Id,
  value: z.number().finite(),
  unit: z.enum(FACT_UNITS),
  tolerance: z.number().min(0),
});
export type AnswerFact = z.infer<typeof AnswerFactSchema>;

/** What `solution.py` prints as its last stdout line. */
export const SolutionOutputSchema = z.object({ facts: z.array(AnswerFactSchema).min(1) });

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ])
);

/** One tool test: which rows go in, and what solution_tool.py returned for them. */
export const ToolTestSchema = z.object({
  name: Id,
  sample: z.boolean(),
  rows: z.record(z.string(), RowPickSchema),
  expected: JsonValueSchema,
});
export type ToolTest = z.infer<typeof ToolTestSchema>;

export const ANSWER_KEY_VERSION = 2;

export const AnswerKeySchema = z.object({
  schemaVersion: z.literal(ANSWER_KEY_VERSION),
  facts: z.array(AnswerFactSchema).min(1),
  tests: z.array(ToolTestSchema).min(1),
});
export type AnswerKey = z.infer<typeof AnswerKeySchema>;
