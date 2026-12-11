// Turns the AI review's 1–5 scores into final dimension scores: sets hidden tests from the pass
// rate, applies the caps that keep scores in line with the automated checks, and computes the
// weighted overall score. Pure, so every cap is unit-tested.

import {
  AI_DIMENSIONS,
  type AiRubricDimension,
  RUBRIC_DIMENSIONS,
  type RubricDimension,
} from "@/lib/scenarios/schema";

/** Adjustment notes that start with this are about the overall score, not their dimension. */
export const OVERALL_NOTE_PREFIX = "The overall score is";
export const isOverallNote = (note: string) => note.startsWith(OVERALL_NOTE_PREFIX);

export const DIMENSION_LABELS: Record<RubricDimension, string> = {
  problem_breakdown: "Problem breakdown",
  client_questions: "Questions to the client",
  coach_questions: "Questions to the coach",
  checking_work: "Checking your work",
  client_note: "Note to the client",
  hidden_tests: "Hidden tests",
};

/** Labels for dimensions older grades were scored on. */
const LEGACY_LABELS: Record<string, string> = {
  client_questioning: "Client questioning",
  verification: "Verification of AI output",
  plan_concreteness: "Plan concreteness",
  note_clarity: "Note clarity and accuracy",
  code_correctness: "Code correctness and robustness",
  time_management: "Time management",
};

/** A readable label for any dimension key, including ones from older or unknown rubrics. */
export function dimensionLabel(key: string): string {
  const known = (DIMENSION_LABELS as Record<string, string>)[key] ?? LEGACY_LABELS[key];
  if (known) return known;
  const words = key.replace(/[_-]+/g, " ").trim();
  return words ? words[0]?.toUpperCase() + words.slice(1) : key;
}

/** A grade's dimension keys in display order: the current rubric, older ones, then the rest. */
export function dimensionKeys(dimensions: Record<string, unknown> | null | undefined): string[] {
  if (!dimensions) return [];
  const order = [...RUBRIC_DIMENSIONS, ...Object.keys(LEGACY_LABELS)] as string[];
  const keys = Object.keys(dimensions);
  return [
    ...order.filter((k) => keys.includes(k)),
    ...keys.filter((k) => !order.includes(k)).sort(),
  ];
}

export const CAP_SCORE = 2;
/** Fewer than this share of hidden tests passing caps the overall score. */
export const HIDDEN_CAP_PASS_RATE = 0.5;
export const OVERALL_CAP = 3;

export interface AiDimension {
  score: number;
  evidence: string;
  suggestion: string;
}

export interface DimensionScore {
  /** The AI review's score, clamped to 1–5. Null when N/A or set by code. */
  ai: number | null;
  /** Hidden tests only: 1 + 4 × the pass rate. */
  automated: number | null;
  /** After caps and missing-deliverable rules. Null when N/A. */
  final: number | null;
  na: boolean;
  /** Why the score was limited or set by code, if it was. */
  adjustments: string[];
  evidence: string;
  suggestion: string;
}

export interface ScoreInput {
  ai: Record<AiRubricDimension, AiDimension>;
  weights: Record<RubricDimension, number>;
  /** Hidden tests passed / total; 0 when none passed. */
  testPassRate: number;
  hiddenTests: { passed: number; total: number };
  planEmpty: boolean;
  noteEmpty: boolean;
  wrongNoteClaims: number;
  /** The consultant sent the coach at least one message. */
  coachUsed: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const clampScore = (n: number) => Math.min(5, Math.max(1, Math.round(Number.isFinite(n) ? n : 1)));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function scoreDimensions(input: ScoreInput): {
  dimensions: Record<RubricDimension, DimensionScore>;
  overall: number | null;
} {
  const dimensions = {} as Record<RubricDimension, DimensionScore>;
  for (const id of AI_DIMENSIONS) {
    const review = input.ai[id];
    const d: DimensionScore = {
      ai: clampScore(review.score),
      automated: null,
      final: null,
      na: false,
      adjustments: [],
      evidence: review.evidence,
      suggestion: review.suggestion,
    };
    let final = d.ai as number;

    if (id === "coach_questions" && !input.coachUsed) {
      dimensions[id] = {
        ...d,
        ai: null,
        na: true,
        adjustments: ["Not scored: you didn't ask the coach anything."],
      };
      continue;
    }
    if (id === "problem_breakdown" && input.planEmpty && final > CAP_SCORE) {
      final = CAP_SCORE;
      d.adjustments.push(`Capped at ${CAP_SCORE} because the plan is empty.`);
    }
    if (id === "client_note") {
      if (input.noteEmpty) {
        final = 1;
        d.adjustments.push("Set to 1 because the note to the client is empty.");
      } else if (input.wrongNoteClaims > 0 && final > CAP_SCORE) {
        final = CAP_SCORE;
        d.adjustments.push(
          `Capped at ${CAP_SCORE} because ${input.wrongNoteClaims} number${input.wrongNoteClaims > 1 ? "s" : ""} in the note ${input.wrongNoteClaims > 1 ? "are" : "is"} wrong.`
        );
      }
    }
    dimensions[id] = { ...d, final: round2(final) };
  }

  const rate = Math.min(
    1,
    Math.max(0, Number.isFinite(input.testPassRate) ? input.testPassRate : 0)
  );
  const automated = round2(1 + 4 * rate);
  const hidden: DimensionScore = {
    ai: null,
    automated,
    final: automated,
    na: false,
    adjustments: [
      `Set by code: 1 + 4 × the share of hidden tests passed (${input.hiddenTests.passed} of ${plural(input.hiddenTests.total, "test")}).`,
    ],
    evidence: `${input.hiddenTests.passed} of ${plural(input.hiddenTests.total, "hidden test")} passed.`,
    suggestion:
      rate === 1
        ? "Keep running the sample tests and checking rows against the data before you hand in."
        : "Run the sample tests after each step, and check a few rows by hand against the data for the cases they don't cover.",
  };
  dimensions.hidden_tests = hidden;

  let weighted = 0;
  let totalWeight = 0;
  for (const id of RUBRIC_DIMENSIONS) {
    const final = dimensions[id].final;
    const w = input.weights[id];
    if (final === null || w <= 0) continue;
    weighted += w * final;
    totalWeight += w;
  }
  let overall = totalWeight > 0 ? round2(weighted / totalWeight) : null;
  if (overall !== null && rate < HIDDEN_CAP_PASS_RATE && overall > OVERALL_CAP) {
    overall = OVERALL_CAP;
    hidden.adjustments.push(
      `${OVERALL_NOTE_PREFIX} capped at ${OVERALL_CAP} because fewer than half the hidden tests passed.`
    );
  }
  return { dimensions, overall };
}
