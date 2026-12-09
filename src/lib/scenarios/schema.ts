import { z } from "zod/v4";

export const SCENARIO_SCHEMA_VERSION = 1;

export const RUBRIC_DIMENSIONS = [
  "client_questioning",
  "verification",
  "plan_concreteness",
  "note_clarity",
  "code_correctness",
  "time_management",
] as const;
export type RubricDimension = (typeof RUBRIC_DIMENSIONS)[number];

export const FACT_UNITS = ["count", "usd", "percent", "days", "ratio"] as const;
export type FactUnit = (typeof FACT_UNITS)[number];

const Id = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/, "use lower_snake_case");
const ColumnName = z.string().min(1).max(64);

export const KeyColumnSchema = z.object({
  name: ColumnName,
  meaning: z.string().min(1),
  type: z.enum(["string", "number"]),
});

export const ValueColumnSchema = z.object({
  name: ColumnName,
  meaning: z.string().min(1),
  type: z.enum(["string", "number"]),
  tolerance: z.number().min(0),
});

export const OutputContractSchema = z
  .object({
    mode: z.enum(["row-set", "group"]),
    keyColumns: z.array(KeyColumnSchema).min(1),
    groupColumn: z.object({ name: ColumnName, meaning: z.string().min(1) }).nullable(),
    valueColumns: z.array(ValueColumnSchema),
    description: z.string().min(1),
  })
  .refine((c) => (c.mode === "group") === (c.groupColumn !== null), {
    message: "group mode needs a groupColumn; row-set mode must not have one",
  });
export type OutputContract = z.infer<typeof OutputContractSchema>;

export const HiddenFactSchema = z.object({
  id: Id,
  content: z.string().min(1),
  revealCondition: z.string().min(1),
  affects: z.array(Id).min(1),
});
export type HiddenFact = z.infer<typeof HiddenFactSchema>;

export const ScenarioSchema = z.object({
  schemaVersion: z.literal(SCENARIO_SCHEMA_VERSION),
  title: z.string().min(1).max(120),
  domain: z.string().min(1).max(60),
  difficulty: z.enum(["easy", "medium", "hard"]),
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
  lateMessage: z.object({ atMinute: z.number().positive(), content: z.string().min(1) }).optional(),
  /** What the client shows when asked for an example of the output they expect. */
  exampleOutput: z.string().min(1).optional(),
  timers: z.object({
    part1Minutes: z.number().int().min(1),
    part2Minutes: z.number().int().min(1),
  }),
  outputContract: OutputContractSchema,
  rubricWeights: z.object(
    Object.fromEntries(RUBRIC_DIMENSIONS.map((d) => [d, z.number().min(0)])) as Record<
      RubricDimension,
      z.ZodNumber
    >
  ),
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

export const ANSWER_KEY_VERSION = 1;

export const AnswerKeySchema = z.object({
  schemaVersion: z.literal(ANSWER_KEY_VERSION),
  facts: z.array(AnswerFactSchema).min(1),
  expectedOutputCsv: z.string(),
});
export type AnswerKey = z.infer<typeof AnswerKeySchema>;
