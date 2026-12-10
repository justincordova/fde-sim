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

/** An approximation word or sign right before a number ("about 4,800", "~$4.2M"). */
const APPROX_BEFORE =
  /(?:\b(?:about|around|roughly|nearly|approximately|approx\.?|almost|close to)|~|≈)\s*$/i;
/** Dates are removed before numbers are read, so "2026-07-01" isn't 2026, 7 and 1. */
const DATE = /\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g;
/** One number: thousands groups must be whole ("4,812"), so "1,2,3" stays three numbers. */
const NUMBER = String.raw`[-−]?\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*(?:k|mm|m|bn|b|thousand|million|billion)\b)?%?`;
/** Between the two ends of a range: a tight hyphen ("30-40"), a dash ("30 – 40") or "to". */
const RANGE_JOIN = String.raw`(?:-|\s*[–—]\s*|\s+to\s+)`;
/**
 * A number or a range standing on its own: not glued to letters, digits or joiners, so IDs
 * ("L8", "Q3", "E2043") and ordinals ("3rd") aren't read as numbers.
 */
const NUMBER_TOKEN = new RegExp(
  String.raw`(?<![\p{L}\p{N}_.:/\-–—])(${NUMBER})(?:${RANGE_JOIN}(${NUMBER}))?(?![\p{L}\p{N}_:])`,
  "giu"
);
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
  /** Where the token starts in the text (for a range, where the range starts). */
  index: number;
  /** Set on both ends of a range ("30–40"), by absolute value. */
  range: { low: number; high: number } | null;
}

function parseNumber(raw: string): Omit<NumberToken, "index" | "range"> | null {
  const text = raw.replace(/%$/, "");
  const suffix = text.match(/[a-z]+$/i)?.[0]?.toLowerCase() ?? "";
  const numeric = text
    .replace(/[a-z]+$/i, "")
    .replace(/[$,\s]/g, "")
    .replace("−", "-");
  const n = Number(numeric);
  if (!Number.isFinite(n) || numeric === "" || numeric === "-") return null;
  const decimals = numeric.includes(".") ? (numeric.split(".")[1]?.length ?? 0) : 0;
  return { value: n * (MULTIPLIERS[suffix] ?? 1), decimals, magnitude: suffix !== "" };
}

/**
 * Every number written in a text, with magnitude suffixes applied ("$4.2M" is 4,200,000). Both
 * ends of a range are returned, each marked with the range.
 */
export function extractNumbers(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];
  const withoutDates = text.replace(DATE, (d) => " ".repeat(d.length));
  for (const match of withoutDates.matchAll(NUMBER_TOKEN)) {
    const index = match.index ?? 0;
    const first = parseNumber(match[1] ?? "");
    const second = match[2] === undefined ? null : parseNumber(match[2]);
    if (!first) continue;
    if (!second) {
      tokens.push({ ...first, index, range: null });
      continue;
    }
    // "from 30 to 40" is a change between two figures, and "-5 to 10" spans a sign change: both
    // are two separate numbers, not a range.
    const fromTo =
      /\sto\s/.test(match[0] ?? "") && /\bfrom\s*$/i.test(withoutDates.slice(0, index));
    if (fromTo || Math.sign(first.value) * Math.sign(second.value) < 0) {
      const secondIndex = index + (match[0] ?? "").lastIndexOf(match[2] ?? "");
      tokens.push({ ...first, index, range: null }, { ...second, index: secondIndex, range: null });
      continue;
    }
    const ends = [Math.abs(first.value), Math.abs(second.value)];
    const range = { low: Math.min(...ends), high: Math.max(...ends) };
    tokens.push({ ...first, index, range }, { ...second, index, range });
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

export interface ClaimForm {
  decimals: number;
  estimate: boolean;
  /** The claimed value is actually written in the quote. */
  inQuote: boolean;
  /** The claimed value is one end of a range written in the quote ("30–40"). */
  range: { low: number; high: number } | null;
}

/**
 * How the claim was written, read from the quote by code: decimal places, and whether the
 * number itself signals an estimate (its own magnitude suffix, or an approximation word right
 * before it). The model's `precision` never loosens this, and an estimate sign on another
 * number in the same quote doesn't count.
 */
export function claimForm(claim: NumberClaim): ClaimForm {
  const target = Math.abs(claim.value);
  const token = extractNumbers(claim.quote).find((t) => near(Math.abs(t.value), target));
  const decimalsOfValue = String(claim.value).split(".")[1]?.length ?? 0;
  if (!token) return { decimals: decimalsOfValue, estimate: false, inQuote: false, range: null };
  const before = claim.quote.slice(Math.max(0, token.index - 24), token.index);
  return {
    decimals: token.magnitude ? decimalsOfValue : token.decimals,
    estimate: token.magnitude || APPROX_BEFORE.test(before),
    inQuote: true,
    range: token.range,
  };
}

/**
 * Whether a claim matches a true value. A range matches when the value falls inside it (within
 * tolerance), or either end would match on its own.
 */
function formMatches(claim: number, truth: number, form: ClaimForm, tolerance: number): boolean {
  if (!form.range) return valueMatches(claim, truth, form, tolerance);
  const { low, high } = form.range;
  const t = Math.abs(truth);
  // Only a narrow range counts as covering the value; "1–1000" would cover almost anything.
  const narrow = high - low <= Math.max(2 * tolerance, 0.25 * high);
  if (narrow && t >= low - tolerance - 1e-9 && t <= high + tolerance + 1e-9) return true;
  return valueMatches(low, truth, form, tolerance) || valueMatches(high, truth, form, tolerance);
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
  // Any correct rounding counts, so "1.01" for 1.005 and "13%" or "12%" for 12.5% both match.
  return Math.abs(c - t) <= 0.5 * 10 ** -form.decimals + 1e-9;
}

/** The factor that converts a fact's value into the claim's unit, or null when incompatible. */
export function unitFactor(claim: ClaimUnit, fact: FactUnit): number | null {
  if (claim === fact) return 1;
  if (claim === "percent" && fact === "ratio") return 100;
  if (claim === "ratio" && fact === "percent") return 0.01;
  return null;
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

function matchesFact(claim: NumberClaim, fact: FactLike, form: ClaimForm) {
  const factor = unitFactor(claim.unit, fact.unit);
  if (factor === null) return false;
  return formMatches(claim.value, fact.value * factor, form, fact.tolerance * factor);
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
        explanation: form.range
          ? `The range ${fmt(form.range.low)}–${fmt(form.range.high)} covers ${mapped.name}.`
          : `Matches ${mapped.name}.`,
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
    return wrongOrUnverified(base, ctx, `${mapped.name} is ${fmt(expected)}.`, {
      unitsEqual: claim.unit === mapped.unit,
      inQuote: form.inQuote,
      range: form.range !== null,
    });
  });
}

/**
 * A wrong number. It only counts against note accuracy (and triggers the cap) when code can
 * confirm it: a note claim, quoted word for word, with the value written in the quote, in
 * exactly the mapped fact's unit.
 */
function wrongOrUnverified(
  claim: Omit<CheckedClaim, "status" | "explanation">,
  ctx: ClaimContext,
  why: string,
  checks: { unitsEqual: boolean; inQuote: boolean; range: boolean }
): CheckedClaim {
  if (claim.source === "plan") {
    return {
      ...claim,
      status: "wrong",
      counts: false,
      explanation: `${why} Plan numbers can be early estimates, so this doesn't count against you.`,
    };
  }
  const quote = squash(claim.quote);
  const problem =
    quote === "" || !squash(ctx.note).includes(quote)
      ? "The quote isn't word for word in the note"
      : !checks.inQuote
        ? "The number isn't written in the quote"
        : !checks.unitsEqual
          ? "Its unit doesn't exactly match the fact's"
          : checks.range
            ? "It's a range, not a single figure"
            : null;
  if (problem) {
    return {
      ...claim,
      status: "unverified-mapping",
      explanation: `${why} ${problem}, so this can't lower the score.`,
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
 * A claim the grader didn't rule on is checked as the fact it was mapped to, so leaving a ruling
 * out can't lift the cap; the quote and unit checks in `wrongOrUnverified` still apply.
 */
export function applyAssistantRulings(
  claims: CheckedClaim[],
  rulings: AssistantRuling[],
  ctx: ClaimContext
): CheckedClaim[] {
  return claims.map((claim, i) => {
    if (claim.status !== "assistant-sourced") return claim;
    const ruling = rulings.find((r) => r.claimIndex === i) ?? {
      claimIndex: i,
      sameQuantity: true,
      explanation:
        "The grader didn't rule on it, so it's checked against the fact it was mapped to.",
    };
    if (!ruling.sameQuantity) {
      return { ...claim, status: "different-quantity", explanation: ruling.explanation };
    }
    const fact = ctx.facts.find((f) => f.name === claim.factId);
    const form = claimForm(claim);
    return wrongOrUnverified(
      claim,
      ctx,
      `Taken from the data assistant, whose code got ${claim.factId} wrong (the answer key says ${fmt(claim.expected ?? 0)}). ${ruling.explanation}`,
      { unitsEqual: fact?.unit === claim.unit, inQuote: form.inQuote, range: form.range !== null }
    );
  });
}

export function countedWrongNoteClaims(claims: CheckedClaim[]): number {
  return claims.filter((c) => c.counts).length;
}
