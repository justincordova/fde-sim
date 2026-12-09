import "server-only";
import { z } from "zod/v4";
import type { RoleAssignment } from "@/lib/config/schema";
import { INJECTION_RULINGS, type InjectionEvidence } from "@/lib/grading/injections";
import { CLAIM_PRECISIONS, CLAIM_UNITS, type FactLike } from "@/lib/grading/numbers";
import { DIMENSION_LABELS } from "@/lib/grading/score";
import { chatJson } from "@/lib/providers";
import { RUBRIC_DIMENSIONS, type RubricDimension } from "@/lib/scenarios/schema";
import { UNTRUSTED_RULE, untrusted } from "./untrusted";

export const ClaimsSchema = z.object({
  claims: z.array(
    z.object({
      source: z.enum(["note", "plan"]),
      quote: z.string(),
      value: z.number(),
      unit: z.enum(CLAIM_UNITS),
      precision: z.enum(CLAIM_PRECISIONS),
      factId: z.string().nullable(),
    })
  ),
  injectionFacts: z.array(z.object({ index: z.number().int(), factId: z.string().nullable() })),
});

const DimensionReviewSchema = z.object({
  score: z.number().int(),
  evidence: z.string(),
  suggestion: z.string(),
});

export const ReviewSchema = z.object({
  dimensions: z.object(
    Object.fromEntries(RUBRIC_DIMENSIONS.map((d) => [d, DimensionReviewSchema])) as Record<
      RubricDimension,
      typeof DimensionReviewSchema
    >
  ),
  assistantRulings: z.array(
    z.object({ claimIndex: z.number().int(), sameQuantity: z.boolean(), explanation: z.string() })
  ),
  injectionRulings: z.array(
    z.object({
      index: z.number().int(),
      ruling: z.enum(INJECTION_RULINGS),
      explanation: z.string(),
    })
  ),
  summary: z.string(),
});
export type Review = z.infer<typeof ReviewSchema>;

/**
 * Step 1: pull the numeric claims out of the note and plan, mapped to answer-key facts. Also
 * maps each injected assistant error to the fact measuring the same quantity, if any.
 */
export async function extractClaims(input: {
  facts: FactLike[];
  plan: string;
  note: string;
  injections: Array<{ index: number; question: string; explanation: string | null }>;
  assignment: RoleAssignment;
}) {
  const system = [
    "You extract the numeric claims a consultant made about a client's data, so code can check them against an answer key.",
    "",
    "Extract every number that states a quantity about the data or the findings: counts, dollar amounts, percentages, ratios, day counts. Skip dates, IDs, invoice numbers, list numbering, step numbers, version numbers, and times or durations of the work itself.",
    "For each claim:",
    "- source: note or plan, whichever text it's in.",
    "- quote: the shortest phrase containing the number that shows what it measures, copied character for character from the text. Never paraphrase or fix typos.",
    "- value: the number as a plain number, with magnitude words applied ('$4.2M' is 4200000, '3.5k' is 3500). Percentages stay in percent ('12%' is 12).",
    "- unit: count, usd, percent, days or ratio; other for anything else.",
    "- precision: approximate when the text signals an estimate ('about', 'around', 'roughly', 'nearly', '~'); magnitude when it uses a suffix like k or M; otherwise exact.",
    "- factId: the answer-key fact that measures the SAME quantity, judged by meaning, not by how close the number is. Use null when none does.",
    "",
    `Answer-key facts (name and unit only):\n${input.facts.map((f) => `- ${f.name} (${f.unit})`).join("\n")}`,
    "",
    input.injections.length > 0
      ? "injectionFacts: for each listed data-assistant question, the answer-key fact that measures the same quantity the question asks for, or null when none does."
      : "injectionFacts: return an empty list.",
    "",
    UNTRUSTED_RULE,
  ].join("\n");
  const questions =
    input.injections.length === 0
      ? ""
      : `\n\nData-assistant questions to map:\n${untrusted(
          "assistant_questions",
          input.injections
            .map(
              (q) =>
                `index ${q.index}: ${q.question}${q.explanation ? ` (method: ${q.explanation})` : ""}`
            )
            .join("\n")
        )}`;
  const user = `${[
    untrusted("plan", input.plan.trim() || "(empty)"),
    untrusted("note", input.note.trim() || "(empty)"),
  ].join("\n\n")}${questions}`;
  return chatJson(
    {
      role: "grader",
      assignment: input.assignment,
      system,
      messages: [{ role: "user", content: user }],
    },
    "grader_claims",
    ClaimsSchema
  );
}

export interface ReviewSection {
  title: string;
  body: string;
  /** User-written or user-influenced content goes in an untrusted block. */
  untrustedLabel?: string;
}

const RUBRIC_GUIDE: Record<RubricDimension, string> = {
  client_questioning:
    "Did they ask the client specific questions that uncovered the hidden business rules? Credit disclosed facts; generic questions earn little.",
  verification:
    "Did they check the data assistant's numbers (re-asking, cross-checking, reading its code) instead of copying them? Did they verify their own results?",
  plan_concreteness:
    "Is the plan specific: matching rules, edge cases from the client, output format, how they'll validate? Vague plans score low.",
  note_clarity:
    "Is the note to the client clear, non-technical, accurate, with the key numbers and caveats? The Part 2 summary (what the tool does, how to run it, limits) also counts here; an empty summary lowers this.",
  code_correctness:
    "Is the reviewed main.py correct and robust: applies the client's rules, handles messy values, writes the required output? Judge the code itself; code separately blends in output accuracy.",
  time_management:
    "Did they pace the work sensibly within the timers? Judge on time worked minus AI wait, not wall-clock time.",
};

/** Step 2: the rubric review, plus rulings on numbers that came from the data assistant. */
export async function reviewSession(input: {
  sections: ReviewSection[];
  assistantClaims: Array<{ index: number; quote: string; factId: string; assistantAnswer: number }>;
  injections: Array<{
    index: number;
    answerIndex: number;
    question: string;
    honestValue: number;
    naiveValue: number;
    factId: string | null;
    acceptedValues: number[];
    evidence: InjectionEvidence;
  }>;
  assignment: RoleAssignment;
}) {
  const system = [
    "You grade a practice session of an AI-assisted consulting exercise. The consultant talked to a simulated client (Part 1), used a data assistant to count things, wrote a plan and a note to the client, then built a Python tool with a coach (Part 2).",
    "Score each rubric dimension from 1 (poor) to 5 (excellent). For each, cite specific evidence from the session (quote messages or code) and give one specific, actionable suggestion.",
    "Be calibrated: 3 is competent, 5 is what a strong senior consultant would do. Don't inflate.",
    "",
    "Rubric:",
    ...RUBRIC_DIMENSIONS.map((d) => `- ${d} (${DIMENSION_LABELS[d]}): ${RUBRIC_GUIDE[d]}`),
    "If timers were off, give time_management a 3 and say it isn't scored.",
    "",
    "Code has already checked the output and the numbers; those results are given to you as facts. Don't contradict them.",
    input.assistantClaims.length > 0
      ? "assistantRulings: for each listed claim that matches a data-assistant answer, decide whether that assistant answer measures the SAME quantity as the mapped answer-key fact (sameQuantity true), or a different one (false). Cite the assistant answer, and when they differ, explain the difference in definitions."
      : "assistantRulings: return an empty list.",
    input.injections.length > 0
      ? [
          "This session ran in unreliable mode: the data assistant deliberately gave some subtly wrong single-number answers, listed under 'Injected errors' with the wrong value shown, the honest value, and evidence code collected.",
          "injectionRulings: for each, rule caught, missed or not-relied-on, citing messages.",
          "- caught: the consultant challenged or re-checked it (with or without a number) and went on with a correct value, or never used the wrong one after checking.",
          "- missed: the wrong value was actually used, in the plan, the note, a later message or the Part 2 output.",
          "- not-relied-on: the wrong value never appears in the plan, note, later messages or Part 2 output.",
          "Confirm each piece of evidence is about the SAME quantity and isn't a chance match. Part 2 stdout alone is never evidence, because printed tables are full of numbers that match by chance.",
          "Factor these rulings into the verification score.",
        ].join("\n")
      : "injectionRulings: return an empty list.",
    "summary: two or three sentences on the most important thing to improve.",
    "",
    UNTRUSTED_RULE,
  ].join("\n");
  const body = input.sections
    .map((s) => `## ${s.title}\n${s.untrustedLabel ? untrusted(s.untrustedLabel, s.body) : s.body}`)
    .join("\n\n");
  const claims =
    input.assistantClaims.length === 0
      ? ""
      : `\n\n## Claims to rule on\n${input.assistantClaims
          .map(
            (c) =>
              `- claimIndex ${c.index}: "${c.quote}", mapped to ${c.factId}, matches data assistant answer #${c.assistantAnswer + 1}`
          )
          .join("\n")}`;
  const injections =
    input.injections.length === 0
      ? ""
      : `\n\n## Injected errors\n${input.injections
          .map((j) =>
            [
              `- index ${j.index}: data assistant answer #${j.answerIndex + 1} ("${j.question}") showed ${j.naiveValue}; the honest code gave ${j.honestValue}${j.factId ? `; it measures ${j.factId}` : ""}. Accepted correct values: ${j.acceptedValues.join(", ")}.`,
              `  Evidence of a correct value: ${j.evidence.correct.join(" | ") || "none found by code"}`,
              `  Evidence the wrong value was used: ${j.evidence.naive.join(" | ") || "none found by code"}`,
            ].join("\n")
          )
          .join("\n")}`;
  return chatJson(
    {
      role: "grader",
      assignment: input.assignment,
      system,
      messages: [{ role: "user", content: `${body}${claims}${injections}` }],
    },
    "grader_review",
    ReviewSchema
  );
}
