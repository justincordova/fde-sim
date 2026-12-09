import type { RubricDimension } from "@/lib/scenarios/schema";
import type { Session } from "@/lib/sessions/schema";
import type { DiffLine } from "./diff";
import type { InjectionReport } from "./injections";
import type { CheckedClaim, FactLike } from "./numbers";
import type { OutputComparison } from "./output-compare";
import type { CoachShare } from "./process";
import type { DimensionScore } from "./score";
import type { GradedSnapshot, ReviewedCodeSource } from "./snapshot";

export const GRADE_SCHEMA_VERSION = 1;

export interface PartTiming {
  workedMs: number | null;
  limitMs: number | null;
  aiWaitMs: number;
}

/**
 * One grading run, saved as grades/<n>.json. Grades are only served once a session is over,
 * so they include the hidden facts and the answer key for the debrief.
 */
export interface Grade {
  schemaVersion: typeof GRADE_SCHEMA_VERSION;
  n: number;
  sessionId: string;
  scenarioId: string;
  scenarioTitle: string;
  createdAt: string;
  /** Incomplete when the AI review failed: no overall score, and model-based signals pending. */
  status: "complete" | "incomplete";
  error: string | null;
  graderModel: string | null;
  session: {
    state: Session["state"];
    mode: Session["mode"];
    timersEnabled: boolean;
    ignoreAiWait: boolean;
    finishedAt: string | null;
  };
  output: {
    snapshot: GradedSnapshot | null;
    comparison: OutputComparison;
    f1: number;
  };
  reviewedCode: {
    source: ReviewedCodeSource;
    runN: number | null;
    code: string;
    note: string;
    /** Edits made after the reviewed run that never ran, or null when there are none. */
    laterEdits: DiffLine[] | null;
  };
  numbers: { status: "done" | "pending"; claims: CheckedClaim[] };
  process: {
    facts: Array<{ id: string; content: string; disclosed: boolean; qualifiedOnly: boolean }>;
    runs: { total: number; onTime: number; succeeded: number };
    coach: CoachShare & { inserts: number; pastes: number };
    time: { part1: PartTiming; part2: PartTiming };
  };
  answerKey: FactLike[];
  /** Unreliable mode: each injected assistant error and whether it was caught. Absent on older grades. */
  unreliable?: { enabled: boolean; probability: number; injections: InjectionReport[] };
  dimensions: Record<RubricDimension, DimensionScore> | null;
  overall: number | null;
  summary: string | null;
}

export interface GradeSummary {
  n: number;
  status: Grade["status"];
  overall: number | null;
  graderModel: string | null;
  dimensions: Partial<Record<RubricDimension, number | null>>;
  createdAt: string;
}

export function summarizeGrade(grade: Grade): GradeSummary {
  return {
    n: grade.n,
    status: grade.status,
    overall: grade.overall,
    graderModel: grade.graderModel,
    dimensions: grade.dimensions
      ? Object.fromEntries(Object.entries(grade.dimensions).map(([k, v]) => [k, v.final]))
      : {},
    createdAt: grade.createdAt,
  };
}
