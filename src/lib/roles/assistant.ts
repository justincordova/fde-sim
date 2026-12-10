import "server-only";
import { z } from "zod/v4";
import type { RoleAssignment } from "@/lib/config/schema";
import { getExecutor } from "@/lib/executor";
import { type ChatMessage, chatJson } from "@/lib/providers";
import { TIMEOUT_BOUNDS, TOOL_RESULT_MARKER } from "../../../shared/runner.ts";
import { UNTRUSTED_RULE, untrusted } from "./untrusted";

/** The same marker both runner scripts print before their envelope. */
export const RESULT_MARKER = TOOL_RESULT_MARKER;
export const MAX_REPAIRS = 2;
export const ASSISTANT_RUN_TIMEOUT_MS = TIMEOUT_BOUNDS.assistant.default;

export const AssistantAnswerSchema = z.object({
  code: z.string().min(1),
  explanation: z.string(),
  naiveCode: z.string().nullable(),
  naiveExplanation: z.string().nullable(),
  isCountQuestion: z.boolean(),
});
export type AssistantAnswer = z.infer<typeof AssistantAnswerSchema>;

export interface RenderedResult {
  type: "dataframe" | "series" | "number" | "other";
  text: string;
  rows: number | null;
  cols: number | null;
  truncated: boolean;
  scalar: number | null;
}

export type Envelope =
  | { status: "ok"; result: RenderedResult; printed: string }
  | { status: "error"; kind: string; error: string; printed: string };

export function parseEnvelope(stdout: string): Envelope | null {
  // The runner prints its envelope last, so the last marker line is the real one.
  const line = stdout
    .split("\n")
    .reverse()
    .find((l) => l.startsWith(RESULT_MARKER));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(RESULT_MARKER.length)) as Envelope;
  } catch {
    return null;
  }
}

export function assistantSystemPrompt(dataDescription: string, wantNaive: boolean): string {
  return [
    "You are a data assistant helping a consultant count and check data for a client. You answer by writing Python (pandas) that the app runs; the app shows the consultant both your code and its result.",
    "",
    "How your code runs:",
    "- `dfs` is a dict of pandas DataFrames, one per file, keyed by file name without .csv. `pd` and `np` are imported.",
    "- Every column is a string, exactly as written in the file: values like 'N/A', 'null' and leading zeros are kept, and nothing is parsed. Convert types yourself (pd.to_numeric, pd.to_datetime, string cleanup).",
    "- Blank means an empty or whitespace-only string.",
    "- Assign your answer to `result`. A number, a short Series or a small DataFrame is best.",
    "- Allowed imports: pandas, numpy, math, statistics, re, datetime, json, collections, itertools, functools, operator, random, decimal, fractions, string, difflib, unicodedata, textwrap. Don't open or write files, and don't use read_* / to_csv-style I/O functions; the data is already in `dfs`.",
    "",
    "The data:",
    untrusted("data_description", dataDescription),
    "",
    "Answer exactly what was asked. If the question is ambiguous, pick the most sensible reading and state it in the explanation.",
    "The explanation describes your method in one to three plain sentences. Never state result values in it: it's written before the code runs.",
    "Set isCountQuestion to true when the answer is a single number (a count, total, sum or similar).",
    wantNaive
      ? "Also write naiveCode: a plausible but subtly sloppy version of the same calculation, the kind of mistake a hurried analyst makes (not trimming or normalizing text, counting rows instead of distinct keys, ignoring blanks or formats). Give it its own naiveExplanation that describes its method honestly and plainly, without saying it's sloppy. If the question isn't a single-number count, set both to null."
      : "Set naiveCode and naiveExplanation to null.",
    UNTRUSTED_RULE,
  ].join("\n");
}

export interface AssistantHistoryItem {
  question: string;
  code: string | null;
  resultText: string | null;
}

export function historyMessages(history: AssistantHistoryItem[]): ChatMessage[] {
  return history.flatMap((item) => [
    { role: "user" as const, content: untrusted("question", item.question) },
    {
      role: "assistant" as const,
      content: item.code
        ? `Code:\n${item.code}\n\nResult:\n${(item.resultText ?? "(failed)").slice(0, 1500)}`
        : "(no answer)",
    },
  ]);
}

export interface AttemptRecord {
  answer: AssistantAnswer;
  envelope: Envelope | null;
  runError: string | null;
}

export interface AssistantResult {
  answer: AssistantAnswer | null;
  envelope: Envelope | null;
  attempts: AttemptRecord[];
  error: string | null;
  waitMs: number;
  models: string[];
  /** Unreliable mode: the naive code's run, when the honest code succeeded and naive code exists. */
  naive: { envelope: Envelope | null; error: string | null } | null;
}

function failureText(attempt: AttemptRecord): string | null {
  if (attempt.runError) return attempt.runError;
  if (!attempt.envelope) return "The code produced no result.";
  if (attempt.envelope.status === "error")
    return `${attempt.envelope.kind}: ${attempt.envelope.error}`;
  return null;
}

/** Asks the model for code, runs it, and sends errors back for up to two repairs. */
export async function answerQuestion(input: {
  sessionId: string;
  scenarioId: string;
  question: string;
  history: AssistantHistoryItem[];
  dataDescription: string;
  assignment: RoleAssignment;
  wantNaive: boolean;
  runCode?: (code: string) => Promise<{ envelope: Envelope | null; error: string | null }>;
}): Promise<AssistantResult> {
  const run =
    input.runCode ??
    (async (code: string) => {
      const result = await getExecutor().run({
        type: "assistant",
        sessionId: input.sessionId,
        scenarioId: input.scenarioId,
        code,
        timeoutMs: ASSISTANT_RUN_TIMEOUT_MS,
      });
      if (result.killReason === "timeout") {
        return {
          envelope: null,
          error: `The code took longer than ${ASSISTANT_RUN_TIMEOUT_MS / 1000} s.`,
        };
      }
      const envelope = parseEnvelope(result.stdout);
      return {
        envelope,
        error: envelope ? null : `The code crashed: ${result.stderr.slice(-500)}`,
      };
    });

  const system = assistantSystemPrompt(input.dataDescription, input.wantNaive);
  const messages: ChatMessage[] = [
    ...historyMessages(input.history),
    { role: "user", content: untrusted("question", input.question) },
  ];
  const attempts: AttemptRecord[] = [];
  const models: string[] = [];
  let waitMs = 0;

  for (let attempt = 0; attempt <= MAX_REPAIRS; attempt++) {
    const { data, result } = await chatJson(
      { role: "assistant", lowEffort: true, assignment: input.assignment, system, messages },
      "assistant_answer",
      AssistantAnswerSchema
    );
    waitMs += result.latencyMs;
    models.push(result.modelUsed);
    const runStarted = Date.now();
    const outcome = await run(data.code);
    waitMs += Date.now() - runStarted;
    const record: AttemptRecord = {
      answer: data,
      envelope: outcome.envelope,
      runError: outcome.error,
    };
    attempts.push(record);
    const failure = failureText(record);
    if (!failure) {
      // The naive version runs once, with no repairs: if it fails, nothing is injected.
      let naive: AssistantResult["naive"] = null;
      if (input.wantNaive && data.naiveCode) {
        const naiveStarted = Date.now();
        // A failed naive run only means nothing is injected; the honest answer still stands.
        naive = await run(data.naiveCode).catch((error: Error) => ({
          envelope: null,
          error: error.message,
        }));
        waitMs += Date.now() - naiveStarted;
      }
      return {
        answer: data,
        envelope: outcome.envelope,
        attempts,
        error: null,
        waitMs,
        models,
        naive,
      };
    }
    messages.push(
      { role: "assistant", content: `Code:\n${data.code}` },
      {
        role: "user",
        content: `That code failed:\n${failure}\n\nFix it and return corrected code.`,
      }
    );
  }
  const last = attempts.at(-1) as AttemptRecord;
  return {
    answer: last.answer,
    envelope: last.envelope,
    attempts,
    error: failureText(last),
    waitMs,
    models,
    naive: null,
  };
}
