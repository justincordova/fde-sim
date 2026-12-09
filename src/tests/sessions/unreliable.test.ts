import { describe, expect, it } from "vitest";
import { decideInjection, MAX_INJECTIONS } from "@/lib/sessions/unreliable";

const base = {
  enabled: true,
  isCountQuestion: true,
  honest: 1148,
  naive: 1143,
  past: [],
  probability: 0.3,
  roll: 0.1,
};

describe("decideInjection", () => {
  it("injects when both results are single numbers that differ and the roll lands", () => {
    expect(decideInjection(base)).toEqual({ inject: true });
  });

  it("respects the probability", () => {
    expect(decideInjection({ ...base, roll: 0.3 })).toEqual({ inject: false, reason: "roll" });
    expect(decideInjection({ ...base, probability: 1, roll: 0.999 })).toEqual({ inject: true });
  });

  it("never injects when off, for non-count questions, or without two numbers", () => {
    expect(decideInjection({ ...base, enabled: false }).inject).toBe(false);
    expect(decideInjection({ ...base, isCountQuestion: false }).inject).toBe(false);
    expect(decideInjection({ ...base, naive: null })).toEqual({
      inject: false,
      reason: "not-a-number",
    });
    expect(decideInjection({ ...base, honest: null })).toEqual({
      inject: false,
      reason: "not-a-number",
    });
  });

  it("never injects when the naive result agrees", () => {
    expect(decideInjection({ ...base, naive: 1148 })).toEqual({ inject: false, reason: "agree" });
  });

  it(`stops after ${MAX_INJECTIONS} injected errors`, () => {
    const past = [
      { honestValue: 1, naiveValue: 2 },
      { honestValue: 3, naiveValue: 4 },
      { honestValue: 5, naiveValue: 6 },
    ];
    expect(decideInjection({ ...base, past })).toEqual({ inject: false, reason: "limit" });
  });

  it("never injects again on a re-check of an injected quantity", () => {
    const past = [{ honestValue: 1148, naiveValue: 1150 }];
    expect(decideInjection({ ...base, past })).toEqual({ inject: false, reason: "recheck" });
    const pastNaive = [{ honestValue: 900, naiveValue: 1148 }];
    expect(decideInjection({ ...base, past: pastNaive })).toEqual({
      inject: false,
      reason: "recheck",
    });
  });
});
