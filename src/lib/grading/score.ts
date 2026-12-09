// Turns the AI review's 1–5 scores into final dimension scores: blends code correctness with
// the hidden tests passed, applies the caps that keep scores in line with the automated checks, and
// computes the weighted overall score. Pure, so every cap is unit-tested.

import { RUBRIC_DIMENSIONS, type RubricDimension } from "@/lib/scenarios/schema";

export const DIMENSION_LABELS: Record<RubricDimension, string> = {
  client_questioning: "Client questioning",
  verification: "Verification of AI output",
  plan_concreteness: "Plan concreteness",
  note_clarity: "Note clarity and accuracy",
  code_correctness: "Code correctness and robustness",
  time_management: "Time management",
};

export const CODE_CAP_PASS_RATE = 0.5;
export const CAP_SCORE = 2;

export interface AiDimension {
  score: number;
  evidence: string;
  suggestion: string;
}

export interface DimensionScore {
  /** The AI review's score, clamped to 1–5. Null when N/A. */
  ai: number | null;
  /** Code correctness only: 1 + 4 × the hidden-test pass rate. */
  automated: number | null;
  /** After blending, caps and missing-deliverable rules. Null when N/A. */
  final: number | null;
  na: boolean;
  /** Why the score was limited or set by code, if it was. */
  adjustments: string[];
  evidence: string;
  suggestion: string;
}

export interface ScoreInput {
  ai: Record<RubricDimension, AiDimension>;
  weights: Record<RubricDimension, number>;
  /** Hidden tests passed / total; 0 when none passed. */
  testPassRate: number;
  timersEnabled: boolean;
  planEmpty: boolean;
  noteEmpty: boolean;
  wrongNoteClaims: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const clampScore = (n: number) => Math.min(5, Math.max(1, Math.round(Number.isFinite(n) ? n : 1)));

export function scoreDimensions(input: ScoreInput): {
  dimensions: Record<RubricDimension, DimensionScore>;
  overall: number | null;
} {
  const dimensions = {} as Record<RubricDimension, DimensionScore>;
  for (const id of RUBRIC_DIMENSIONS) {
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

    if (id === "time_management" && !input.timersEnabled) {
      dimensions[id] = {
        ...d,
        ai: null,
        na: true,
        adjustments: ["Timers were off, so time management isn't scored."],
      };
      continue;
    }
    if (id === "code_correctness") {
      const rate = input.testPassRate;
      d.automated = round2(1 + 4 * rate);
      final = 0.5 * final + 0.5 * d.automated;
      d.adjustments.push(
        `Blended half and half with the hidden tests (${Math.round(rate * 100)}% passed).`
      );
      if (rate < CODE_CAP_PASS_RATE && final > CAP_SCORE) {
        final = CAP_SCORE;
        d.adjustments.push(
          `Capped at ${CAP_SCORE} because fewer than ${CODE_CAP_PASS_RATE * 100}% of the hidden tests passed.`
        );
      }
    }
    if (id === "plan_concreteness" && input.planEmpty) {
      final = 1;
      d.adjustments.push("Set to 1 because the plan is empty.");
    }
    if (id === "note_clarity") {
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

  let weighted = 0;
  let totalWeight = 0;
  for (const id of RUBRIC_DIMENSIONS) {
    const final = dimensions[id].final;
    const w = input.weights[id];
    if (final === null || w <= 0) continue;
    weighted += w * final;
    totalWeight += w;
  }
  return { dimensions, overall: totalWeight > 0 ? round2(weighted / totalWeight) : null };
}
