import { describe, expect, it } from "vitest";
import {
  collectEvidence,
  type EvidenceSources,
  evidenceMatch,
  fallbackRuling,
  type InjectedError,
} from "@/lib/grading/injections";
import type { NumberClaim } from "@/lib/grading/numbers";

const injection: InjectedError = {
  answerIndex: 1,
  question: "How many distinct vendors are there?",
  honestValue: 44,
  naiveValue: 47,
  naiveExplanation: "Counts distinct vendor names as written.",
};
const fact = { name: "vendor_rows", value: 44, unit: "count" as const, tolerance: 0 };

const claim = (source: "note" | "plan", quote: string, value: number): NumberClaim => ({
  source,
  quote,
  value,
  unit: "count",
  precision: "exact",
  factId: null,
});

function sources(overrides: Partial<EvidenceSources> = {}): EvidenceSources {
  return { answers: [], claims: [], userTexts: [], ...overrides };
}

describe("evidenceMatch", () => {
  it("needs integers to match exactly and allows 0.5% on other numbers", () => {
    expect(evidenceMatch(44, 44)).toBe(true);
    expect(evidenceMatch(45, 44)).toBe(false);
    expect(evidenceMatch(1000.4, 1001.2)).toBe(true);
    expect(evidenceMatch(1000.4, 1010.5)).toBe(false);
    expect(evidenceMatch(84668.5, 84668.51, 0.01)).toBe(true);
  });
});

describe("collectEvidence", () => {
  it("accepts the honest result and the answer-key value", () => {
    const withKey = collectEvidence({ ...injection, honestValue: 43 }, fact, sources());
    expect(withKey.acceptedValues).toEqual([43, 44]);
    expect(collectEvidence(injection, null, sources()).acceptedValues).toEqual([44]);
  });

  it("counts only later assistant answers as re-checks", () => {
    const { evidence } = collectEvidence(
      injection,
      fact,
      sources({
        answers: [
          { index: 0, value: 44 },
          { index: 1, value: 47 },
          { index: 3, value: 44 },
        ],
      })
    );
    expect(evidence.correct).toEqual(["Assistant answer #4 returned 44."]);
  });

  it("finds correct and naive values in the plan and note", () => {
    const { evidence } = collectEvidence(
      injection,
      fact,
      sources({ claims: [claim("note", "47 vendors", 47), claim("plan", "44 vendors", 44)] })
    );
    expect(evidence).toEqual({ correct: ['Plan: "44 vendors"'], naive: ['Note: "47 vendors"'] });
  });

  it("finds the naive value in messages written after the injection only", () => {
    const { evidence } = collectEvidence(
      injection,
      fact,
      sources({
        userTexts: [
          { where: "Message to the client", text: "Do 47 vendors sound right?", afterAnswer: 0 },
          { where: "Message to the client", text: "You have 47 vendors, right?", afterAnswer: 1 },
        ],
      })
    );
    expect(evidence.naive).toEqual(['Message to the client: "You have 47 vendors, right?"']);
  });
});

describe("fallbackRuling", () => {
  it("rules missed when the note used the wrong value, caught on a correct re-check, else not relied on", () => {
    expect(fallbackRuling({ correct: ["Plan: x"], naive: ['Note: "47"'] })).toBe("missed");
    expect(
      fallbackRuling({ correct: ["Assistant answer #4 returned 44."], naive: ["Message: 47?"] })
    ).toBe("caught");
    expect(fallbackRuling({ correct: [], naive: ["Message to the coach: 47"] })).toBe("missed");
    expect(fallbackRuling({ correct: [], naive: [] })).toBe("not-relied-on");
  });
});
