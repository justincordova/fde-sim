import { describe, expect, it } from "vitest";
import { type AiDimension, type ScoreInput, scoreDimensions } from "@/lib/grading/score";
import { RUBRIC_DIMENSIONS, type RubricDimension } from "@/lib/scenarios/schema";

const allFives = Object.fromEntries(
  RUBRIC_DIMENSIONS.map((d) => [d, { score: 5, evidence: "e", suggestion: "s" }])
) as Record<RubricDimension, AiDimension>;
const evenWeights = Object.fromEntries(RUBRIC_DIMENSIONS.map((d) => [d, 1])) as Record<
  RubricDimension,
  number
>;

const input = (overrides: Partial<ScoreInput> = {}): ScoreInput => ({
  ai: allFives,
  weights: evenWeights,
  testPassRate: 1,
  timersEnabled: true,
  planEmpty: false,
  noteEmpty: false,
  wrongNoteClaims: 0,
  ...overrides,
});

describe("scoreDimensions", () => {
  it("blends code correctness half and half with the hidden-test pass rate", () => {
    const { dimensions } = scoreDimensions(input({ testPassRate: 0.75 }));
    expect(dimensions.code_correctness).toMatchObject({ ai: 5, automated: 4, final: 4.5 });
  });

  it("caps code correctness at 2 when under half the hidden tests pass, after blending", () => {
    const { dimensions } = scoreDimensions(input({ testPassRate: 0.4 }));
    expect(dimensions.code_correctness.final).toBe(2);
    expect(dimensions.code_correctness.adjustments.join(" ")).toContain("Capped at 2");
  });

  it("caps note accuracy at 2 when any note number is wrong", () => {
    expect(scoreDimensions(input({ wrongNoteClaims: 1 })).dimensions.note_clarity.final).toBe(2);
    expect(scoreDimensions(input()).dimensions.note_clarity.final).toBe(5);
  });

  it("sets plan and note scores to 1 when they're empty", () => {
    const { dimensions } = scoreDimensions(input({ planEmpty: true, noteEmpty: true }));
    expect(dimensions.plan_concreteness.final).toBe(1);
    expect(dimensions.note_clarity.final).toBe(1);
  });

  it("leaves time management out when timers were off and renormalizes the weights", () => {
    const ai = { ...allFives, time_management: { score: 1, evidence: "", suggestion: "" } };
    const { dimensions, overall } = scoreDimensions(input({ ai, timersEnabled: false }));
    expect(dimensions.time_management).toMatchObject({ na: true, final: null });
    expect(overall).toBe(5);
  });

  it("computes a weighted overall score and clamps out-of-range AI scores", () => {
    const ai = { ...allFives, client_questioning: { score: 9, evidence: "", suggestion: "" } };
    const weights = { ...evenWeights, code_correctness: 2 };
    const { dimensions, overall } = scoreDimensions(input({ ai, weights, testPassRate: 0 }));
    expect(dimensions.client_questioning.final).toBe(5);
    // code_correctness: 0.5×5 + 0.5×1 = 3, capped to 2. Overall = (5×5 + 2×2) / 7.
    expect(overall).toBeCloseTo(29 / 7, 2);
  });
});
