import { z } from "zod/v4";
import { ROLES } from "@/constants/roles";
import { RoleAssignmentSchema } from "@/lib/config/schema";

export const SESSION_SCHEMA_VERSION = 1;
export const DELIVERABLES = ["plan", "note", "summary", "mainPy"] as const;
export type DeliverableName = (typeof DELIVERABLES)[number];

export const STEPS = [1, 2, 3, 4, 5] as const;
export type Step = (typeof STEPS)[number];

const Iso = z.string();

const DeliverableSchema = z.object({
  text: z.string(),
  revision: z.number().int().min(0),
  /** The tab that wrote each recent revision, for conflict detection. */
  writers: z.array(z.object({ revision: z.number().int(), tabId: z.string() })),
  updatedAt: Iso.nullable(),
});
export type Deliverable = z.infer<typeof DeliverableSchema>;

const PartSchema = z.object({
  startedAt: Iso.nullable(),
  deadline: Iso.nullable(),
  endedAt: Iso.nullable(),
});

export const SessionSchema = z.object({
  schemaVersion: z.literal(SESSION_SCHEMA_VERSION),
  id: z.string(),
  scenarioId: z.string(),
  scenarioHash: z.string(),
  runnerVersion: z.string(),
  createdAt: Iso,
  mode: z.enum(["exam", "practice"]),
  timers: z.object({
    enabled: z.boolean(),
    part1Minutes: z.number().int().min(1),
    part2Minutes: z.number().int().min(1),
  }),
  ignoreAiWait: z.boolean(),
  unreliable: z.object({ enabled: z.boolean(), probability: z.number().min(0).max(1) }),
  roles: z.object(
    Object.fromEntries(ROLES.map((r) => [r, RoleAssignmentSchema])) as Record<
      (typeof ROLES)[number],
      typeof RoleAssignmentSchema
    >
  ),
  modelsUsed: z.record(z.string(), z.array(z.string())),
  state: z.enum(["part1", "between", "part2", "finished", "abandoned"]),
  step: z.number().int().min(1).max(5),
  maxStep: z.number().int().min(1).max(5),
  part1: PartSchema,
  part2: PartSchema,
  /** Exam mode: Part 2 starts by itself at this time if the user hasn't started it. */
  part2AutoStartAt: Iso.nullable(),
  pausedAt: Iso.nullable(),
  pauses: z.array(z.object({ part: z.enum(["part1", "part2"]), startedAt: Iso, endedAt: Iso })),
  aiWaitMs: z.object({ part1: z.number(), part2: z.number() }),
  /**
   * AI calls in progress, tracked only with "Don't count AI waits": a part isn't ended at its
   * deadline while one is pending, so the reply can still move the deadline later.
   */
  aiPending: z
    .array(z.object({ id: z.string(), part: z.enum(["part1", "part2"]), startedAt: Iso }))
    .default([]),
  deliverables: z.object({
    plan: DeliverableSchema,
    note: DeliverableSchema,
    summary: DeliverableSchema,
    mainPy: DeliverableSchema,
  }),
  disclosedFactIds: z.array(z.string()),
  runCount: z.number().int().min(0),
  finishedAt: Iso.nullable(),
});
export type Session = z.infer<typeof SessionSchema>;

export const MAIN_PY_TEMPLATE = `import pandas as pd

# Input files are in data/, relative to the working directory.
# Write your result to output/result.csv (see Output requirements).
`;
