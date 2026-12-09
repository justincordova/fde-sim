import { describe, expect, it } from "vitest";
import {
  type AiDimension,
  dimensionKeys,
  dimensionLabel,
  type ScoreInput,
  scoreDimensions,
} from "@/lib/grading/score";
import {
  AI_DIMENSIONS,
  type AiRubricDimension,
  RUBRIC_DIMENSIONS,
  type RubricDimension,
} from "@/lib/scenarios/schema";

const allFives = Object.fromEntries(
  AI_DIMENSIONS.map((d) => [d, { score: 5, evidence: "e", suggestion: "s" }])
) as Record<AiRubricDimension, AiDimension>;
const evenWeights = Object.fromEntries(RUBRIC_DIMENSIONS.map((d) => [d, 1])) as Record<
  RubricDimension,
  number
>;

const input = (overrides: Partial<ScoreInput> = {}): ScoreInput => ({
  ai: allFives,
  weights: evenWeights,
  testPassRate: 1,
  hiddenTests: { passed: 4, total: 4 },
  planEmpty: false,
  noteEmpty: false,
  wrongNoteClaims: 0,
  coachUsed: true,
  ...overrides,
});

describe("scoreDimensions", () => {
  it("sets hidden tests from the pass rate alone, never from the AI", () => {
    const { dimensions } = scoreDimensions(
      input({ testPassRate: 0.75, hiddenTests: { passed: 3, total: 4 } })
    );
    expect(dimensions.hidden_tests).toMatchObject({ ai: null, automated: 4, final: 4 });
    expect(dimensions.hidden_tests.evidence).toBe("3 of 4 hidden tests passed.");
  });

  it("caps the overall score at 3 when under half the hidden tests pass", () => {
    const { dimensions, overall } = scoreDimensions(
      input({ testPassRate: 0.4, hiddenTests: { passed: 2, total: 5 } })
    );
    // Uncapped: (5×5 + 2.6) / 6 = 4.6.
    expect(overall).toBe(3);
    expect(dimensions.hidden_tests.adjustments.join(" ")).toContain("capped at 3");
    expect(scoreDimensions(input({ testPassRate: 0.5 })).overall).toBeGreaterThan(3);
  });

  it("caps the note at 2 when any note number is wrong, and sets it to 1 when empty", () => {
    expect(scoreDimensions(input({ wrongNoteClaims: 1 })).dimensions.client_note.final).toBe(2);
    expect(scoreDimensions(input({ noteEmpty: true })).dimensions.client_note.final).toBe(1);
    expect(scoreDimensions(input()).dimensions.client_note.final).toBe(5);
  });

  it("caps problem breakdown at 2 when the plan is empty", () => {
    const { dimensions } = scoreDimensions(input({ planEmpty: true }));
    expect(dimensions.problem_breakdown.final).toBe(2);
    expect(dimensions.problem_breakdown.adjustments[0]).toContain("plan is empty");
  });

  it("leaves coach questions out when the coach wasn't used and renormalizes the weights", () => {
    const ai = { ...allFives, coach_questions: { score: 1, evidence: "", suggestion: "" } };
    const { dimensions, overall } = scoreDimensions(input({ ai, coachUsed: false }));
    expect(dimensions.coach_questions).toMatchObject({ na: true, final: null });
    expect(overall).toBe(5);
  });

  it("computes a weighted overall score and clamps out-of-range AI scores", () => {
    const ai = { ...allFives, client_questions: { score: 9, evidence: "", suggestion: "" } };
    const weights = { ...evenWeights, hidden_tests: 2 };
    const { dimensions, overall } = scoreDimensions(
      input({ ai, weights, testPassRate: 0.5, hiddenTests: { passed: 2, total: 4 } })
    );
    expect(dimensions.client_questions.final).toBe(5);
    // hidden_tests: 1 + 4×0.5 = 3. Overall = (5×5 + 2×3) / 7.
    expect(overall).toBeCloseTo(31 / 7, 2);
  });
});

describe("dimension labels", () => {
  it("labels current, older and unknown dimension keys", () => {
    expect(dimensionLabel("hidden_tests")).toBe("Hidden tests");
    expect(dimensionLabel("code_correctness")).toBe("Code correctness and robustness");
    expect(dimensionLabel("some_new_thing")).toBe("Some new thing");
  });

  it("orders a grade's keys: current rubric, older rubric, then the rest", () => {
    expect(
      dimensionKeys({ zeta: 1, verification: 1, hidden_tests: 1, problem_breakdown: 1 })
    ).toEqual(["problem_breakdown", "hidden_tests", "verification", "zeta"]);
    expect(dimensionKeys(null)).toEqual([]);
  });
});
