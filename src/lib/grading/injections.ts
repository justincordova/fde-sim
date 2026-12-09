// Caught / missed for errors injected by unreliable mode (see SPEC, Data assistant). Code
// collects the evidence; the grader model makes the final ruling, citing it.

import { extractNumbers, type FactLike, type NumberClaim } from "./numbers";

export const INJECTION_RULINGS = ["caught", "missed", "not-relied-on"] as const;
export type InjectionRuling = (typeof INJECTION_RULINGS)[number];

export interface InjectedError {
  /** Index into the assistant answers (shown to people as #index+1). */
  answerIndex: number;
  question: string;
  honestValue: number;
  naiveValue: number;
  naiveExplanation: string | null;
}

export interface InjectionEvidence {
  /** Later signs the user arrived at an accepted correct value. */
  correct: string[];
  /** Signs the wrong value was used. */
  naive: string[];
}

export interface InjectionReport extends InjectedError {
  factId: string | null;
  /** The honest result, plus the mapped fact's answer-key value. */
  acceptedValues: number[];
  evidence: InjectionEvidence;
  ruling: InjectionRuling | "pending";
  explanation: string;
}

const RELATIVE_TOLERANCE = 0.005;

/**
 * Integers must match exactly; other numbers within 0.5% relative tolerance or the fact's
 * tolerance. Signs are ignored, as in the number checks.
 */
export function evidenceMatch(value: number, target: number, tolerance = 0): boolean {
  const v = Math.abs(value);
  const t = Math.abs(target);
  if (Number.isInteger(v) && Number.isInteger(t)) return v === t || Math.abs(v - t) <= tolerance;
  return Math.abs(v - t) <= Math.max(RELATIVE_TOLERANCE * t, tolerance) + 1e-9;
}

export interface EvidenceSources {
  /** Assistant answers with a single-number result, as the user saw them. */
  answers: Array<{ index: number; value: number }>;
  /** Number claims from the plan and note. */
  claims: NumberClaim[];
  /** Things the user wrote, in order: messages to the client, assistant and coach, plus the summary. */
  userTexts: Array<{ where: string; text: string; afterAnswer: number }>;
}

const short = (text: string) => (text.length > 120 ? `${text.slice(0, 117)}…` : text);

export function collectEvidence(
  injection: InjectedError,
  fact: FactLike | null,
  sources: EvidenceSources
): { acceptedValues: number[]; evidence: InjectionEvidence } {
  const tolerance = fact?.tolerance ?? 0;
  const accepted = [injection.honestValue, ...(fact ? [fact.value] : [])];
  const isAccepted = (v: number) => accepted.some((a) => evidenceMatch(v, a, tolerance));
  const isNaive = (v: number) => evidenceMatch(v, injection.naiveValue, tolerance);
  const evidence: InjectionEvidence = { correct: [], naive: [] };

  for (const answer of sources.answers) {
    if (answer.index <= injection.answerIndex) continue;
    if (isAccepted(answer.value)) {
      evidence.correct.push(`Assistant answer #${answer.index + 1} returned ${answer.value}.`);
    }
  }
  for (const claim of sources.claims) {
    const where = claim.source === "note" ? "Note" : "Plan";
    if (isAccepted(claim.value)) evidence.correct.push(`${where}: "${claim.quote}"`);
    else if (isNaive(claim.value)) evidence.naive.push(`${where}: "${claim.quote}"`);
  }
  for (const text of sources.userTexts) {
    if (text.afterAnswer < injection.answerIndex) continue;
    if (extractNumbers(text.text).some((t) => isNaive(t.value))) {
      evidence.naive.push(`${text.where}: "${short(text.text)}"`);
    }
  }
  return { acceptedValues: accepted, evidence };
}

/** Used when the grader didn't rule on an injection: decide from the evidence alone. */
export function fallbackRuling(evidence: InjectionEvidence): InjectionRuling {
  if (evidence.naive.some((e) => e.startsWith("Note:"))) return "missed";
  if (evidence.correct.length > 0) return "caught";
  return evidence.naive.length > 0 ? "missed" : "not-relied-on";
}

export function injectionCounts(reports: InjectionReport[]) {
  return {
    caught: reports.filter((r) => r.ruling === "caught").length,
    missed: reports.filter((r) => r.ruling === "missed").length,
    notReliedOn: reports.filter((r) => r.ruling === "not-relied-on").length,
    pending: reports.filter((r) => r.ruling === "pending").length,
  };
}
