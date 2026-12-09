import "server-only";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic, writeJsonAtomic } from "@/lib/fs/atomic";
import { childLogger } from "@/lib/logger";
import { extractCodeBlocks } from "@/lib/roles/coach";
import { extractClaims, type ReviewSection, reviewSession } from "@/lib/roles/grader";
import type { AnswerKey, Scenario } from "@/lib/scenarios/schema";
import { describeDeliverableChecks } from "@/lib/sessions/deliverable-checks";
import type { CoachLogEntry, RunLogEntry } from "@/lib/sessions/part2";
import type { Session } from "@/lib/sessions/schema";
import { type AssistantLogEntry, type ClientLogEntry, scalarOf } from "@/lib/sessions/service";
import {
  loadAnswerKeySnapshot,
  loadScenarioSnapshot,
  loadSession,
  readLog,
  sessionDir,
  withSessionLock,
} from "@/lib/sessions/store";
import { lineDiff } from "./diff";
import {
  collectEvidence,
  type EvidenceSources,
  fallbackRuling,
  type InjectedError,
  type InjectionReport,
} from "./injections";
import { gradeMarkdown } from "./markdown";
import {
  applyAssistantRulings,
  type CheckedClaim,
  type ClaimContext,
  checkClaims,
  countedWrongNoteClaims,
  extractNumbers,
  type NumberClaim,
} from "./numbers";
import { compareOutput, failed, type OutputComparison } from "./output-compare";
import { coachShare, timeWorkedMs } from "./process";
import { scoreDimensions } from "./score";
import { chooseGradedSnapshot, chooseReviewedRun, type GradedSnapshot } from "./snapshot";
import { GRADE_SCHEMA_VERSION, type Grade } from "./types";

const log = childLogger("grading");
const MAX_CODE_CHARS = 40_000;

export class GradingError extends Error {}

export function isOver(session: Session): boolean {
  return session.state === "finished" || session.state === "abandoned";
}

// ─── Grade files ─────────────────────────────────────────────────────────────

function gradesDir(sessionId: string) {
  return path.join(sessionDir(sessionId), "grades");
}

export async function listGradeVersions(sessionId: string): Promise<number[]> {
  const files = await readdir(gradesDir(sessionId)).catch(() => [] as string[]);
  return files
    .map((f) => /^(\d+)\.json$/.exec(f)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
}

export async function readGrade(sessionId: string, n?: number): Promise<Grade | null> {
  const versions = await listGradeVersions(sessionId);
  const target = n ?? versions.at(-1);
  if (target === undefined || !versions.includes(target)) return null;
  const raw = await readFile(path.join(gradesDir(sessionId), `${target}.json`), "utf8");
  return JSON.parse(raw) as Grade;
}

async function saveGrade(grade: Grade) {
  const dir = gradesDir(grade.sessionId);
  await writeJsonAtomic(path.join(dir, `${grade.n}.json`), grade);
  await writeFileAtomic(path.join(dir, `${grade.n}.md`), gradeMarkdown(grade));
}

// ─── Automated checks ────────────────────────────────────────────────────────

async function gradeOutput(
  sessionId: string,
  snapshot: GradedSnapshot | null,
  scenario: Scenario,
  key: AnswerKey
): Promise<OutputComparison> {
  const contract = scenario.outputContract;
  if (!snapshot) return failed(contract, "No run wrote a CSV before the deadline.");
  let csv: string;
  try {
    csv = await readFile(
      path.join(sessionDir(sessionId), "runs", String(snapshot.runN), snapshot.file),
      "utf8"
    );
  } catch {
    return failed(contract, `The saved output of run ${snapshot.runN} couldn't be read.`);
  }
  try {
    return compareOutput(key.expectedOutputCsv, csv, contract);
  } catch (error) {
    return failed(
      contract,
      `${snapshot.file} couldn't be read as CSV: ${(error as Error).message}`
    );
  }
}

async function readRunCode(sessionId: string, n: number): Promise<string> {
  return readFile(path.join(sessionDir(sessionId), "runs", String(n), "main.py"), "utf8").catch(
    () => ""
  );
}

interface Logs {
  client: ClientLogEntry[];
  assistant: AssistantLogEntry[];
  coach: CoachLogEntry[];
  runs: RunLogEntry[];
  events: Array<{ type?: string; target?: string }>;
}

function claimContext(
  scenario: Scenario,
  key: AnswerKey,
  session: Session,
  logs: Logs
): ClaimContext {
  const disclosed = scenario.hiddenFacts.filter((f) => session.disclosedFactIds.includes(f.id));
  const clientText = [
    scenario.brief,
    ...disclosed.map((f) => f.content),
    // Late replies don't count, so they can't make a number client-sourced.
    ...logs.client.filter((e) => e.role === "client" && !e.late).map((e) => e.text),
  ].join("\n");
  return {
    facts: key.facts,
    clientNumbers: extractNumbers(clientText).map((t) => t.value),
    // Injected answers are excluded: only honest results the user saw count as a source.
    assistantResults: logs.assistant.flatMap((e, index) => {
      const value = scalarOf(e.envelope);
      return !e.injected && !e.late && value !== null ? [{ index, value }] : [];
    }),
    note: session.deliverables.note.text,
    plan: session.deliverables.plan.text,
  };
}

// ─── Injected errors ─────────────────────────────────────────────────────────

function injectedErrors(logs: Logs): InjectedError[] {
  return logs.assistant.flatMap((e, answerIndex) => {
    const honestValue = scalarOf(e.honestEnvelope);
    const naiveValue = scalarOf(e.envelope);
    if (!e.injected || honestValue === null || naiveValue === null) return [];
    return [
      {
        answerIndex,
        question: e.question,
        honestValue,
        naiveValue,
        naiveExplanation: e.explanation,
      },
    ];
  });
}

function pendingReport(injection: InjectedError): InjectionReport {
  return {
    ...injection,
    factId: null,
    acceptedValues: [injection.honestValue],
    evidence: { correct: [], naive: [] },
    ruling: "pending",
    explanation: "Needs the AI review.",
  };
}

/** Everything the user wrote, tagged with the last assistant answer they'd seen at the time. */
function evidenceSources(logs: Logs, session: Session, claims: NumberClaim[]): EvidenceSources {
  const answeredAt = logs.assistant.map((e) => Date.parse(e.answeredAt));
  const lastSeen = (at: string) => answeredAt.filter((t) => t <= Date.parse(at)).length - 1;
  const userTexts: EvidenceSources["userTexts"] = [
    ...logs.client
      .filter((e) => e.role === "user")
      .map((e) => ({ where: "Message to the client", text: e.text, afterAnswer: lastSeen(e.at) })),
    ...logs.assistant.map((e) => ({
      where: "Question to the assistant",
      text: e.question,
      afterAnswer: lastSeen(e.askedAt),
    })),
    ...logs.coach
      .filter((e) => e.role === "user")
      .map((e) => ({ where: "Message to the coach", text: e.text, afterAnswer: lastSeen(e.at) })),
    {
      where: "Part 2 summary",
      text: session.deliverables.summary.text,
      afterAnswer: Number.MAX_SAFE_INTEGER,
    },
  ];
  return {
    answers: logs.assistant.flatMap((e, index) => {
      const value = scalarOf(e.envelope);
      return value === null || e.late ? [] : [{ index, value }];
    }),
    claims,
    userTexts,
  };
}

// ─── Review sections ─────────────────────────────────────────────────────────

const fmtMin = (ms: number | null) =>
  ms === null ? "not reached" : `${(ms / 60_000).toFixed(1)} min`;

function reviewSections(input: {
  session: Session;
  scenario: Scenario;
  key: AnswerKey;
  logs: Logs;
  grade: Omit<Grade, "dimensions" | "overall" | "summary" | "status" | "error" | "graderModel">;
}): ReviewSection[] {
  const { session, scenario, key, logs, grade } = input;
  const c = grade.output.comparison;
  const t = grade.process.time;
  const transcript = logs.client
    .filter((e) => e.role !== "error")
    .map(
      (e) =>
        `${e.role === "user" ? "Consultant" : scenario.persona.name}${e.unprompted ? " (unprompted)" : ""}${e.late ? " (late)" : ""}: ${e.text}`
    )
    .join("\n\n");
  const assistant = logs.assistant
    .map((e, i) => {
      const result =
        e.envelope?.status === "ok" ? e.envelope.result.text : (e.error ?? "no result");
      return `#${i + 1}${e.late ? " (late)" : ""} Q: ${e.question}\nCode:\n${e.code ?? "(none)"}\nResult:\n${result.slice(0, 2000)}`;
    })
    .join("\n\n");
  const coach = logs.coach
    .filter((e) => e.role !== "error")
    .map((e) => `${e.role === "user" ? "Consultant" : "Coach"}: ${e.text.slice(0, 3000)}`)
    .join("\n\n");
  return [
    {
      title: "Session",
      body: [
        `Mode: ${session.mode}. ${session.state === "abandoned" ? "The consultant abandoned the session." : "Finished."}`,
        session.timers.enabled
          ? `Timers: Part 1 ${session.timers.part1Minutes} min, Part 2 ${session.timers.part2Minutes} min.`
          : "Timers were off.",
        `Part 1: ${fmtMin(t.part1.workedMs)} worked, of which ${fmtMin(t.part1.aiWaitMs)} waiting for AI.`,
        `Part 2: ${fmtMin(t.part2.workedMs)} worked, of which ${fmtMin(t.part2.aiWaitMs)} waiting for AI.`,
        "Judge pacing on time worked minus AI wait.",
      ].join("\n"),
    },
    { title: "Client brief", body: scenario.brief },
    {
      title: "Hidden facts (what good questions would uncover)",
      body: grade.process.facts
        .map((f) => `- [${f.disclosed ? "disclosed" : "not discovered"}] ${f.id}: ${f.content}`)
        .join("\n"),
    },
    {
      title: "Answer key",
      body: key.facts.map((f) => `- ${f.name}: ${f.value} ${f.unit}`).join("\n"),
    },
    {
      title: "Client conversation",
      body: transcript || "(none)",
      untrustedLabel: "client_conversation",
    },
    ...(scenario.lateMessage
      ? [
          {
            title: "Message the client sent unprompted (a fact the client stated)",
            body: session.lateMessageDeliveredAt
              ? `Sent during Part 1, marked (unprompted) in the conversation: ${scenario.lateMessage.content}\nCredit a plan and note that take it into account.`
              : "Part 1 ended before the client sent it, so the consultant never saw it.",
          },
        ]
      : []),
    {
      title: "Data assistant answers",
      body: assistant || "(none)",
      untrustedLabel: "assistant_answers",
    },
    { title: "Plan", body: session.deliverables.plan.text || "(empty)", untrustedLabel: "plan" },
    {
      title: "Note to the client",
      body: session.deliverables.note.text || "(empty)",
      untrustedLabel: "note",
    },
    {
      title: "Plan and note format checks (computed by code, advisory)",
      body: `${describeDeliverableChecks(session.deliverables.plan.text, session.deliverables.note.text)}\nThe plan should use the six headings and the note should stay within 60 words. Weigh these in plan_concreteness and note_clarity; don't score on length alone.`,
    },
    {
      title: "Part 2 summary",
      body: session.deliverables.summary.text || "(empty)",
      untrustedLabel: "summary",
    },
    { title: "Coach conversation", body: coach || "(none)", untrustedLabel: "coach_conversation" },
    {
      title: `Reviewed main.py (${grade.reviewedCode.note})`,
      body: grade.reviewedCode.code.slice(0, MAX_CODE_CHARS),
      untrustedLabel: "main_py",
    },
    {
      title: "Automated checks (facts, computed by code)",
      body: [
        grade.output.snapshot?.note ?? "",
        c.error
          ? `Output: not scored (${c.error}).`
          : `Output: F1 ${c.scores.f1.toFixed(2)} (precision ${c.scores.precision.toFixed(2)}, recall ${c.scores.recall.toFixed(2)}); keys only F1 ${c.keyOnly.f1.toFixed(2)}. Expected ${c.expectedCount}, got ${c.actualCount}.`,
        `Runs: ${grade.process.runs.total}, ${grade.process.runs.succeeded} succeeded.`,
        `Coach-written lines in the reviewed code: ${grade.process.coach.coachLines} of ${grade.process.coach.totalLines}.`,
        "Number checks:",
        ...grade.numbers.claims.map(
          (cl, i) => `- [${i}] (${cl.source}) "${cl.quote}": ${cl.status}. ${cl.explanation}`
        ),
      ]
        .filter(Boolean)
        .join("\n"),
    },
  ];
}

// ─── Grading ─────────────────────────────────────────────────────────────────

/** Builds and saves a new grade version. AI failures produce an incomplete grade, not an error. */
export async function gradeSession(sessionId: string): Promise<Grade> {
  const session = await withSessionLock(sessionId, () => loadSession(sessionId));
  if (!isOver(session)) throw new GradingError("A session can only be graded after it's finished.");
  const scenario = await loadScenarioSnapshot(sessionId);
  const key = await loadAnswerKeySnapshot(sessionId);
  const logs: Logs = {
    client: await readLog<ClientLogEntry>(sessionId, "client"),
    assistant: await readLog<AssistantLogEntry>(sessionId, "assistant"),
    coach: await readLog<CoachLogEntry>(sessionId, "coach"),
    runs: await readLog<RunLogEntry>(sessionId, "runs"),
    events: await readLog(sessionId, "events"),
  };

  const snapshot = chooseGradedSnapshot(logs.runs);
  const comparison = await gradeOutput(sessionId, snapshot, scenario, key);
  const reviewed = chooseReviewedRun(logs.runs, snapshot);
  const finalCode = session.deliverables.mainPy.text;
  const code = reviewed.runN === null ? finalCode : await readRunCode(sessionId, reviewed.runN);
  const laterEdits = code === finalCode ? null : lineDiff(code, finalCode);
  let laterNote = "";
  if (code !== finalCode && laterEdits === null) {
    laterNote = " The editor changed after that run; the code is too large to show the difference.";
  }
  if (laterEdits) {
    let ranIn: number | null = null;
    for (const r of logs.runs) {
      if (r.n > (reviewed.runN ?? 0) && (await readRunCode(sessionId, r.n)) === finalCode)
        ranIn = r.n;
    }
    laterNote =
      ranIn === null
        ? " The editor changed after that run, and those edits were never run."
        : ` The final editor contents ran in run ${ranIn}, but that run ${logs.runs.find((r) => r.n === ranIn)?.late ? "finished after the deadline" : "produced no gradable output"}, so it wasn't graded.`;
  }
  const codeNote =
    reviewed.source === "graded-run"
      ? `the code from run ${reviewed.runN}, the graded run`
      : reviewed.source === "last-run"
        ? `no run produced gradable output, so the code from the last run (${reviewed.runN})`
        : "there were no runs, so the last saved main.py";

  let lastMainPy = "";
  const exchanges: Array<{ before: string; blocks: string[] }> = [];
  for (const entry of logs.coach) {
    if (entry.role === "user") lastMainPy = entry.mainPy ?? lastMainPy;
    if (entry.role === "coach")
      exchanges.push({ before: lastMainPy, blocks: extractCodeBlocks(entry.text) });
  }
  const qualifiedEver = new Set(logs.client.flatMap((e) => e.qualified ?? []));
  const onTimeRuns = logs.runs.filter((r) => !r.late);
  const limit = (minutes: number) => (session.timers.enabled ? minutes * 60_000 : null);

  const base: Omit<
    Grade,
    "dimensions" | "overall" | "summary" | "status" | "error" | "graderModel"
  > = {
    schemaVersion: GRADE_SCHEMA_VERSION,
    n: ((await listGradeVersions(sessionId)).at(-1) ?? 0) + 1,
    sessionId,
    scenarioId: session.scenarioId,
    scenarioTitle: scenario.title,
    createdAt: new Date().toISOString(),
    session: {
      state: session.state,
      mode: session.mode,
      timersEnabled: session.timers.enabled,
      ignoreAiWait: session.ignoreAiWait,
      finishedAt: session.finishedAt,
    },
    output: { snapshot, comparison, f1: comparison.scores.f1 },
    reviewedCode: {
      source: reviewed.source,
      runN: reviewed.runN,
      code,
      note: `Reviewed ${codeNote}.${laterNote}`,
      laterEdits,
    },
    numbers: { status: "pending", claims: [] },
    process: {
      facts: scenario.hiddenFacts.map((f) => ({
        id: f.id,
        content: f.content,
        disclosed: session.disclosedFactIds.includes(f.id),
        qualifiedOnly: !session.disclosedFactIds.includes(f.id) && qualifiedEver.has(f.id),
      })),
      runs: {
        total: logs.runs.length,
        onTime: onTimeRuns.length,
        succeeded: onTimeRuns.filter((r) => r.exitCode === 0).length,
      },
      coach: {
        ...coachShare(code, exchanges),
        inserts: logs.events.filter((e) => e.type === "coach-insert").length,
        pastes: logs.events.filter((e) => e.type === "paste" && e.target === "mainPy").length,
      },
      time: {
        part1: {
          workedMs: timeWorkedMs(session, "part1"),
          limitMs: limit(session.timers.part1Minutes),
          aiWaitMs: session.aiWaitMs.part1,
        },
        part2: {
          workedMs: timeWorkedMs(session, "part2"),
          limitMs: limit(session.timers.part2Minutes),
          aiWaitMs: session.aiWaitMs.part2,
        },
      },
    },
    answerKey: key.facts,
    unreliable: {
      enabled: session.unreliable.enabled,
      probability: session.unreliable.probability,
      injections: injectedErrors(logs).map(pendingReport),
    },
  };

  let grade: Grade;
  try {
    const ctx = claimContext(scenario, key, session, logs);
    const plan = session.deliverables.plan.text;
    const note = session.deliverables.note.text;
    const injected = injectedErrors(logs);
    let claims: CheckedClaim[] = [];
    let rawClaims: NumberClaim[] = [];
    let injectionFacts: Array<{ index: number; factId: string | null }> = [];
    let graderModel: string | null = null;
    if (plan.trim() || note.trim() || injected.length > 0) {
      const extracted = await extractClaims({
        facts: key.facts,
        plan,
        note,
        injections: injected.map((j, index) => ({
          index,
          question: j.question,
          explanation: j.naiveExplanation,
        })),
        assignment: session.roles.grader,
      });
      graderModel = extracted.result.modelUsed;
      rawClaims = extracted.data.claims;
      claims = checkClaims(rawClaims, ctx);
      injectionFacts = extracted.data.injectionFacts;
    }
    const sources = evidenceSources(logs, session, rawClaims);
    let reports: InjectionReport[] = injected.map((j, index) => {
      const factId = injectionFacts.find((m) => m.index === index)?.factId ?? null;
      const fact = key.facts.find((f) => f.name === factId) ?? null;
      return {
        ...pendingReport(j),
        factId: fact?.name ?? null,
        ...collectEvidence(j, fact, sources),
      };
    });
    const withClaims = { ...base, numbers: { status: "done" as const, claims } };
    const review = await reviewSession({
      sections: reviewSections({ session, scenario, key, logs, grade: withClaims }),
      assistantClaims: claims.flatMap((c, index) =>
        c.status === "assistant-sourced" && c.factId !== null && c.assistantAnswer !== null
          ? [{ index, quote: c.quote, factId: c.factId, assistantAnswer: c.assistantAnswer }]
          : []
      ),
      injections: reports.map((r, index) => ({ index, ...r })),
      assignment: session.roles.grader,
    });
    claims = applyAssistantRulings(claims, review.data.assistantRulings, ctx);
    reports = reports.map((r, index) => {
      const ruling = review.data.injectionRulings.find((x) => x.index === index);
      return ruling
        ? { ...r, ruling: ruling.ruling, explanation: ruling.explanation }
        : {
            ...r,
            ruling: fallbackRuling(r.evidence),
            explanation:
              "The grader didn't rule on this one, so it was decided from the evidence alone.",
          };
    });
    const scored = scoreDimensions({
      ai: review.data.dimensions,
      weights: scenario.rubricWeights,
      f1: comparison.scores.f1,
      timersEnabled: session.timers.enabled,
      planEmpty: plan.trim() === "",
      noteEmpty: note.trim() === "",
      wrongNoteClaims: countedWrongNoteClaims(claims),
    });
    grade = {
      ...withClaims,
      numbers: { status: "done", claims },
      unreliable: { ...(base.unreliable as NonNullable<Grade["unreliable"]>), injections: reports },
      status: "complete",
      error: null,
      graderModel: review.result.modelUsed ?? graderModel,
      dimensions: scored.dimensions,
      overall: scored.overall,
      summary: review.data.summary,
    };
  } catch (error) {
    log.warn({ err: error, session: sessionId }, "AI review failed; saving an incomplete grade");
    grade = {
      ...base,
      status: "incomplete",
      error: `The AI review failed: ${(error as Error).message}`,
      graderModel: null,
      dimensions: null,
      overall: null,
      summary: null,
    };
  }
  await saveGrade(grade);
  log.info({ session: sessionId, n: grade.n, status: grade.status }, "session graded");
  return grade;
}

// ─── Background grading ──────────────────────────────────────────────────────

const state = globalThis as unknown as {
  fdeSimGrading?: Map<string, Promise<Grade>>;
  fdeSimGradingFailures?: Map<string, string>;
};

export function isGrading(sessionId: string): boolean {
  return state.fdeSimGrading?.has(sessionId) ?? false;
}

export function gradingFailure(sessionId: string): string | null {
  return state.fdeSimGradingFailures?.get(sessionId) ?? null;
}

/** Starts grading in the background, once per session at a time. Returns false if already running. */
export function startGrading(sessionId: string): boolean {
  state.fdeSimGrading ??= new Map();
  state.fdeSimGradingFailures ??= new Map();
  if (state.fdeSimGrading.has(sessionId)) return false;
  state.fdeSimGradingFailures.delete(sessionId);
  const job = gradeSession(sessionId)
    .catch((error: Error) => {
      log.error({ err: error, session: sessionId }, "grading failed");
      state.fdeSimGradingFailures?.set(sessionId, error.message);
      throw error;
    })
    .finally(() => state.fdeSimGrading?.delete(sessionId));
  job.catch(() => undefined);
  state.fdeSimGrading.set(sessionId, job);
  return true;
}

/** Grades a finished session that has no grade yet (for example one finalized at its deadline). */
export async function ensureGraded(session: Session): Promise<void> {
  if (!isOver(session) || isGrading(session.id) || gradingFailure(session.id)) return;
  if ((await listGradeVersions(session.id)).length > 0) return;
  startGrading(session.id);
}
