// Checks the numbers a user wrote in their plan and note against the answer key. The grader
// model only extracts and maps claims; every right/wrong decision here is made by code.

import { FACT_UNITS, type FactUnit } from "@/lib/scenarios/schema";

export const CLAIM_UNITS = [...FACT_UNITS, "other"] as const;
export type ClaimUnit = (typeof CLAIM_UNITS)[number];
export const CLAIM_PRECISIONS = ["exact", "approximate", "magnitude"] as const;
export type ClaimPrecision = (typeof CLAIM_PRECISIONS)[number];

export interface NumberClaim {
  source: "note" | "plan";
  quote: string;
  value: number;
  unit: ClaimUnit;
  precision: ClaimPrecision;
  factId: string | null;
}

export type ClaimStatus =
  /** Matches its mapped fact, or another fact with a compatible unit. */
  | "correct"
  /** Matches a number the client gave (brief, disclosed facts, replies). Never wrong. */
  | "client-sourced"
  /** Matches an honest assistant result; the grader decides if it's the mapped quantity. */
  | "assistant-sourced"
  /** The grader ruled the assistant result measures something else. Not wrong. */
  | "different-quantity"
  /** No answer-key fact measures this quantity, so it isn't checked. */
  | "unmapped"
  /** The mapped fact has an incompatible unit, so it isn't checked. */
  | "unit-mismatch"
  /** Would be wrong, but the quote isn't word for word in the note, so it can't trigger the cap. */
  | "unverified-mapping"
  | "wrong";

export interface CheckedClaim extends NumberClaim {
  status: ClaimStatus;
  /** The fact it matched (may differ from factId when the mapping was wrong). */
  matchedFact: string | null;
  /** The mapped fact's value, converted to the claim's unit. */
  expected: number | null;
  /** Index into the assistant answers, for assistant-sourced claims. */
  assistantAnswer: number | null;
  /** True when a wrong note claim counts against note accuracy (and triggers the cap). */
  counts: boolean;
  explanation: string;
}

export interface FactLike {
  name: string;
  value: number;
  unit: FactUnit;
  tolerance: number;
}

export interface ClaimContext {
  facts: FactLike[];
  /** Numbers from the brief, the disclosed hidden facts and the client's replies. */
  clientNumbers: number[];
  /** Honest single-number assistant results, by answer index. */
  assistantResults: Array<{ index: number; value: number }>;
  note: string;
  plan: string;
}

const APPROX_WORDS =
  /(?:\b(?:about|around|roughly|nearly|approximately|approx\.?|almost|close to)\b|~|≈)/i;
const MAGNITUDE = /\d(?:\.\d+)?\s*(?:k|m|mm|bn|b|thousand|million|billion)\b/i;
const NUMBER_TOKEN =
  /[-−]?\$?\d[\d,]*(?:\.\d+)?(?:\s*(?:k|mm|m|bn|b|thousand|million|billion)\b)?/gi;
const MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mm: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
};

export interface NumberToken {
  value: number;
  decimals: number;
  magnitude: boolean;
}

/** Every number written in a text, with magnitude suffixes applied ("$4.2M" is 4,200,000). */
export function extractNumbers(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];
  for (const match of text.matchAll(NUMBER_TOKEN)) {
    const raw = match[0];
    const suffix = raw.match(/[a-z]+$/i)?.[0]?.toLowerCase() ?? "";
    const numeric = raw
      .replace(/[a-z]+$/i, "")
      .replace(/[$,\s]/g, "")
      .replace("−", "-");
    const n = Number(numeric);
    if (!Number.isFinite(n) || numeric === "" || numeric === "-") continue;
    const decimals = numeric.includes(".") ? (numeric.split(".")[1]?.length ?? 0) : 0;
    tokens.push({ value: n * (MULTIPLIERS[suffix] ?? 1), decimals, magnitude: suffix !== "" });
  }
  return tokens;
}

const near = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** The place value of the last nonzero digit: 4800 → 100, 4.2e6 → 1e5, 0.25 → 0.01. */
export function lastNonzeroPlace(value: number): number {
  const v = Math.abs(value);
  if (v === 0) return 1;
  for (let p = 15; p >= -6; p--) {
    const unit = 10 ** p;
    const q = v / unit;
    if (q >= 1 && near(q, Math.round(q))) return unit;
  }
  return 1e-6;
}

function roundToPlace(value: number, place: number): number {
  return Math.round(value / place) * place;
}

/** How the claim was written: decimal places, and whether it signals an estimate. */
export function claimForm(claim: NumberClaim): { decimals: number; estimate: boolean } {
  const tokens = extractNumbers(claim.quote);
  const closest = tokens.sort(
    (a, b) =>
      Math.abs(Math.abs(a.value) - Math.abs(claim.value)) -
      Math.abs(Math.abs(b.value) - Math.abs(claim.value))
  )[0];
  const decimalsOfValue = String(claim.value).split(".")[1]?.length ?? 0;
  return {
    decimals: closest && !closest.magnitude ? closest.decimals : decimalsOfValue,
    estimate:
      claim.precision !== "exact" ||
      APPROX_WORDS.test(claim.quote) ||
      MAGNITUDE.test(claim.quote) ||
      Boolean(closest?.magnitude),
  };
}

/**
 * Whether a written number matches a true value. Within tolerance always matches. A bare
 * number may drop decimals ("12%" for 12.4%), but rounding away whole-number digits needs an
 * estimate signal ("about 4,800" for 4,812; "$4.2M" for $4,187,330). Signs are ignored,
 * since notes describe direction in words ("$2,122.92 more went out").
 */
export function valueMatches(
  claim: number,
  truth: number,
  form: { decimals: number; estimate: boolean },
  tolerance: number
): boolean {
  const c = Math.abs(claim);
  const t = Math.abs(truth);
  if (Math.abs(c - t) <= tolerance + 1e-9) return true;
  if (form.estimate) return near(roundToPlace(t, lastNonzeroPlace(c)), c);
  return near(roundToPlace(t, 10 ** -form.decimals), c);
}

/** The factor that converts a fact's value into the claim's unit, or null when incompatible. */
export function unitFactor(claim: ClaimUnit, fact: FactUnit): number | null {
  if (claim === fact) return 1;
  if (claim === "percent" && fact === "ratio") return 100;
  if (claim === "ratio" && fact === "percent") return 0.01;
  return null;
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

function matchesFact(claim: NumberClaim, fact: FactLike, form: ReturnType<typeof claimForm>) {
  const factor = unitFactor(claim.unit, fact.unit);
  if (factor === null) return false;
  return valueMatches(claim.value, fact.value * factor, form, fact.tolerance * factor);
}

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 4 });

/** Classifies each claim. Assistant-sourced claims wait for the grader's same-quantity ruling. */
export function checkClaims(claims: NumberClaim[], ctx: ClaimContext): CheckedClaim[] {
  return claims.map((claim) => {
    const form = claimForm(claim);
    const mapped = claim.factId ? (ctx.facts.find((f) => f.name === claim.factId) ?? null) : null;
    const factor = mapped ? unitFactor(claim.unit, mapped.unit) : null;
    const expected = mapped && factor !== null ? mapped.value * factor : null;
    const base = {
      ...claim,
      matchedFact: null,
      expected,
      assistantAnswer: null,
      counts: false,
    };

    if (mapped && matchesFact(claim, mapped, form)) {
      return {
        ...base,
        status: "correct",
        matchedFact: mapped.name,
        explanation: `Matches ${mapped.name}.`,
      };
    }
    const other = ctx.facts.find((f) => f !== mapped && matchesFact(claim, f, form));
    if (other) {
      return {
        ...base,
        status: "correct",
        matchedFact: other.name,
        explanation: mapped
          ? `Matches ${other.name} rather than ${mapped.name}; the mapping was wrong, not the number.`
          : `Matches ${other.name}.`,
      };
    }
    if (ctx.clientNumbers.some((n) => valueMatches(claim.value, n, form, 0))) {
      return {
        ...base,
        status: "client-sourced",
        explanation: "The client gave this number, so it's never marked wrong.",
      };
    }
    const assistant = ctx.assistantResults.find((r) => valueMatches(claim.value, r.value, form, 0));
    if (assistant && expected !== null) {
      return {
        ...base,
        status: "assistant-sourced",
        assistantAnswer: assistant.index,
        explanation: `Matches the data assistant's answer #${assistant.index + 1}. Waiting for the grader to say whether it measures ${mapped?.name}.`,
      };
    }
    if (!mapped) {
      return {
        ...base,
        status: "unmapped",
        assistantAnswer: assistant?.index ?? null,
        explanation: assistant
          ? `Matches the data assistant's answer #${assistant.index + 1}; no answer-key fact measures it.`
          : "No answer-key fact measures this, so it isn't checked.",
      };
    }
    if (expected === null) {
      return {
        ...base,
        status: "unit-mismatch",
        explanation: `Mapped to ${mapped.name}, but that's in ${mapped.unit} and this is in ${claim.unit}, so it isn't checked.`,
      };
    }
    return wrongOrUnverified(base, ctx, `${mapped.name} is ${fmt(expected)}.`);
  });
}

function wrongOrUnverified(
  claim: Omit<CheckedClaim, "status" | "explanation">,
  ctx: ClaimContext,
  why: string
): CheckedClaim {
  if (claim.source === "plan") {
    return {
      ...claim,
      status: "wrong",
      counts: false,
      explanation: `${why} Plan numbers can be early estimates, so this doesn't count against you.`,
    };
  }
  if (!squash(ctx.note).includes(squash(claim.quote))) {
    return {
      ...claim,
      status: "unverified-mapping",
      explanation: `${why} The quote isn't word for word in the note, so this can't lower the score.`,
    };
  }
  return { ...claim, status: "wrong", counts: true, explanation: why };
}

export interface AssistantRuling {
  claimIndex: number;
  sameQuantity: boolean;
  explanation: string;
}

/**
 * Applies the grader's rulings: an assistant number measuring the same quantity but outside
 * tolerance is wrong (the user relied on it without checking); a different quantity isn't.
 * Claims the grader didn't rule on stay assistant-sourced, which never counts as wrong.
 */
export function applyAssistantRulings(
  claims: CheckedClaim[],
  rulings: AssistantRuling[],
  ctx: ClaimContext
): CheckedClaim[] {
  return claims.map((claim, i) => {
    if (claim.status !== "assistant-sourced") return claim;
    const ruling = rulings.find((r) => r.claimIndex === i);
    if (!ruling) return claim;
    if (!ruling.sameQuantity) {
      return { ...claim, status: "different-quantity", explanation: ruling.explanation };
    }
    return wrongOrUnverified(
      claim,
      ctx,
      `Taken from the data assistant, whose code got ${claim.factId} wrong (the answer key says ${fmt(claim.expected ?? 0)}). ${ruling.explanation}`
    );
  });
}

export function countedWrongNoteClaims(claims: CheckedClaim[]): number {
  return claims.filter((c) => c.counts).length;
}
