import { z } from "zod/v4";
import { ROLES } from "@/constants/roles";
import { RoleAssignmentSchema } from "@/lib/config/schema";
import { SCENARIO_ID_RE } from "../../../shared/runner.ts";

export const SESSION_SCHEMA_VERSION = 2;
export const DELIVERABLES = ["plan", "note", "serverPy"] as const;
export type DeliverableName = (typeof DELIVERABLES)[number];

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

/** Hidden test results, recorded once Part 2 is over. Case names reach the browser only in the grade. */
export const HiddenTestsSchema = z.object({
  ranAt: Iso,
  passed: z.number().int().min(0),
  total: z.number().int().min(0),
  cases: z.array(z.object({ name: z.string(), pass: z.boolean(), reason: z.string().nullable() })),
  /** Why no case could run (for example server.py doesn't import), if that's what happened. */
  error: z.string().nullable(),
});
export type HiddenTests = z.infer<typeof HiddenTestsSchema>;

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
    serverPy: DeliverableSchema,
  }),
  disclosedFactIds: z.array(z.string()),
  /** When the scenario's late client message was added to the client chat. */
  lateMessageDeliveredAt: Iso.nullable().default(null),
  /** A client message arrived without being asked for and hasn't been seen yet. */
  clientUnread: z.boolean().default(false),
  /** Sample test runs so far. */
  runCount: z.number().int().min(0),
  hiddenTests: HiddenTestsSchema.nullable().default(null),
  finishedAt: Iso.nullable(),
});
export type Session = z.infer<typeof SessionSchema>;

/**
 * What the browser may ask for when starting a session. The server decides the rest: every
 * session runs under exam rules with the scenario's own timers, so a request that tries to
 * choose a mode, timers or AI-wait handling is rejected.
 */
export const StartSessionRequestSchema = z.strictObject({
  scenarioId: z.string().regex(SCENARIO_ID_RE, "isn't a valid scenario id"),
  unreliable: z.strictObject({ enabled: z.boolean(), probability: z.number().min(0).max(1) }),
});
export type StartSessionRequest = z.infer<typeof StartSessionRequestSchema>;

/**
 * Version 1 sessions had a CSV-writing main.py and a Part 2 summary. Their main.py becomes the
 * serverPy deliverable so History can still show them; the summary is dropped.
 */
export function migrateSession(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const s = raw as Record<string, unknown> & { deliverables?: Record<string, unknown> };
  if (s.schemaVersion !== 1 || !s.deliverables) return raw;
  const { mainPy, summary: _summary, ...rest } = s.deliverables;
  return {
    ...s,
    schemaVersion: SESSION_SCHEMA_VERSION,
    deliverables: { ...rest, serverPy: mainPy },
    hiddenTests: null,
  };
}
