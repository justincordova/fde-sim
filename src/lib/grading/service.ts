import "server-only";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic, writeJsonAtomic } from "@/lib/fs/atomic";
import { childLogger } from "@/lib/logger";
import { extractCodeBlocks } from "@/lib/roles/coach";
import { extractClaims, type ReviewSection, reviewSession } from "@/lib/roles/grader";
import type { AnswerKey, Scenario } from "@/lib/scenarios/schema";
import { describeDeliverableChecks } from "@/lib/sessions/deliverable-checks";
import {
  type CoachLogEntry,
  type CoachRunLogEntry,
  ensureHiddenTests,
  type TestRunLogEntry,
} from "@/lib/sessions/part2";
import type { HiddenTests, Session } from "@/lib/sessions/schema";
import { type AssistantLogEntry, type ClientLogEntry, scalarOf } from "@/lib/sessions/service";
import {
  loadAnswerKeySnapshot,
  loadScenarioSnapshot,
  loadSession,
  readLog,
  sessionDir,
  withSessionLock,
} from "@/lib/sessions/store";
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
import { coachGateStats, coachShare, timeWorkedMs } from "./process";
import { scoreDimensions } from "./score";
import { GRADE_SCHEMA_VERSION, type Grade, type GradeHiddenTests } from "./types";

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
  const files = await readdir(gradesDir(sessionId)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [] as string[];
    throw error;
  });
  return files
    .map((f) => /^(\d+)\.json$/.exec(f)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
}

export async function readGrade(sessionId: string, n?: number): Promise<Grade | null> {
  const versions = await listGradeVersions(sessionId);
  if (n !== undefined) return versions.includes(n) ? readGradeFile(sessionId, n) : null;
  // A damaged latest version falls back to the newest one that still reads.
  for (const version of versions.toReversed()) {
    const grade = await readGradeFile(sessionId, version);
    if (grade) return grade;
  }
  return null;
}

/** One grade version, or null (logged) when its file is damaged. */
async function readGradeFile(sessionId: string, n: number): Promise<Grade | null> {
  const file = path.join(gradesDir(sessionId), `${n}.json`);
  const raw = await readFile(file, "utf8");
  try {
    return JSON.parse(raw) as Grade;
  } catch (error) {
    log.error({ err: error, session: sessionId, n, file }, "grade file is damaged; skipping it");
    return null;
  }
}

async function saveGrade(grade: Grade) {
  const dir = gradesDir(grade.sessionId);
  await writeJsonAtomic(path.join(dir, `${grade.n}.json`), grade);
  await writeFileAtomic(path.join(dir, `${grade.n}.md`), gradeMarkdown(grade));
}

// ─── Automated checks ────────────────────────────────────────────────────────

function gradeHiddenTests(record: HiddenTests): GradeHiddenTests {
  return {
    passed: record.passed,
    total: record.total,
    passRate: record.total === 0 ? 0 : record.passed / record.total,
    cases: record.cases,
    error: record.error,
  };
}

interface Logs {
  client: ClientLogEntry[];
  assistant: AssistantLogEntry[];
  coach: CoachLogEntry[];
  runs: TestRunLogEntry[];
  coachRuns: CoachRunLogEntry[];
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
function evidenceSources(logs: Logs, claims: NumberClaim[]): EvidenceSources {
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

function gateLine(gate: NonNullable<CoachLogEntry["gate"]>): string {
  if (gate.step === null) return "not about a step";
  return gate.understood
    ? `step ${gate.step}, explained`
    : `step ${gate.step}, not explained${gate.missing ? ` (missing: ${gate.missing})` : ""}`;
}

function reviewSections(input: {
  session: Session;
  scenario: Scenario;
  key: AnswerKey;
  logs: Logs;
  grade: Omit<Grade, "dimensions" | "overall" | "summary" | "status" | "error" | "graderModel">;
}): ReviewSection[] {
  const { session, scenario, key, logs, grade } = input;
  const h = grade.hiddenTests;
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
    .map((e) =>
      e.role === "user"
        ? `Consultant: ${e.text.slice(0, 3000)}`
        : `${e.gate ? `[gate: ${gateLine(e.gate)}]\n` : ""}Coach: ${e.text.slice(0, 3000)}`
    )
    .join("\n\n");
  const part2Start = Date.parse(session.part2.startedAt ?? "");
  const runTimeline = logs.runs.map((r) => {
    const at = Date.parse(r.finishedAt) - part2Start;
    return `- Run ${r.n}${Number.isFinite(at) ? ` at ${fmtMin(at)}` : ""}${r.late ? " (late)" : ""}: ${r.passed} of ${r.total} sample tests passed${r.lint && !r.lint.ok ? `; lint: ${r.lint.message}` : ""}${r.runError ? `; error: ${r.runError}` : ""}`;
  });
  const gate = grade.process.coachGate;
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
      body: `${describeDeliverableChecks(session.deliverables.plan.text, session.deliverables.note.text)}\nThe plan should use the six headings and the note should stay within 60 words. Weigh these in problem_breakdown and client_note; don't score on length alone.`,
    },
    {
      title: "Part 2 tool",
      body: `${scenario.tool.name}: ${scenario.tool.docstring}\nSteps:\n${scenario.tool.todos.map((x, i) => `${i + 1}. ${x}`).join("\n")}`,
    },
    {
      title: "Coach conversation",
      body: `Each coach reply is preceded by the gate's verdict on the message it answered, computed before the reply: which step it was about and whether the consultant had explained that step (only then was code allowed).\n\n${coach || "(none)"}`,
      untrustedLabel: "coach_conversation",
    },
    {
      title: "How they asked the coach (computed by code from the gate verdicts)",
      body:
        gate && gate.judged > 0
          ? [
              `${gate.explained} asks explained the step first, ${gate.unexplained} asked for a step without explaining it, ${gate.general} weren't about a step.`,
              `Steps asked about, in order: ${gate.steps.join(", ") || "none"}. Explained on the first ask: ${gate.explainedFirstTime.join(", ") || "none"}.`,
            ].join("\n")
          : "No gate verdicts (the coach wasn't used).",
    },
    {
      title: "The consultant's own sample test runs (computed by code)",
      body: [
        ...(runTimeline.length > 0 ? runTimeline : ["None."]),
        `The coach also ran the sample tests ${grade.process.coachRuns ?? 0} times on its own before replying; those aren't the consultant's and don't count as checking work.`,
      ].join("\n"),
    },
    {
      title: "server.py at hand-in",
      body: grade.reviewedCode.code.slice(0, MAX_CODE_CHARS),
      untrustedLabel: "server_py",
    },
    {
      title: "Automated checks (facts, computed by code)",
      body: [
        h
          ? `Hidden tests: ${h.passed} of ${h.total} passed.${h.error ? ` (${h.error})` : ""}`
          : "Hidden tests: not run.",
        ...(h?.cases ?? []).map(
          (x) => `- ${x.name}: ${x.pass ? "pass" : `fail (${x.reason ?? "no reason"})`}`
        ),
        `Sample test runs by the consultant: ${grade.process.runs.total}, ${grade.process.runs.allPassed} with every sample passing.`,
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
  let session = await withSessionLock(sessionId, () => loadSession(sessionId));
  if (!isOver(session)) throw new GradingError("A session can only be graded after it's finished.");
  const scenario = await loadScenarioSnapshot(sessionId).catch((error: Error) => {
    if (error.name === "ZodError")
      throw new GradingError(
        "This session is from an older version of fde-sim (before Part 2 tools), so it can't be re-graded. Its earlier grades are kept."
      );
    throw error;
  });
  const key = await loadAnswerKeySnapshot(sessionId);

  // Hidden tests need the executor. If it's unavailable, the grade is saved incomplete and a
  // re-grade tries again.
  let hidden: GradeHiddenTests | null = null;
  let hiddenError: string | null = null;
  try {
    hidden = gradeHiddenTests(await ensureHiddenTests(sessionId));
  } catch (error) {
    log.warn({ err: error, session: sessionId }, "hidden tests couldn't run");
    hiddenError = `The hidden tests couldn't run: ${(error as Error).message}`;
  }
  // Hidden tests wait out the save grace period, so reload for the final deliverables.
  session = await withSessionLock(sessionId, () => loadSession(sessionId));
  // Logs too, so the transcript and the deliverables come from the same moment.
  const logs: Logs = {
    client: await readLog<ClientLogEntry>(sessionId, "client"),
    assistant: await readLog<AssistantLogEntry>(sessionId, "assistant"),
    coach: await readLog<CoachLogEntry>(sessionId, "coach"),
    runs: await readLog<TestRunLogEntry>(sessionId, "runs"),
    coachRuns: await readLog<CoachRunLogEntry>(sessionId, "coach-runs"),
    events: await readLog(sessionId, "events"),
  };
  const code = session.deliverables.serverPy.text;

  let lastServerPy = "";
  const exchanges: Array<{ before: string; blocks: string[] }> = [];
  for (const entry of logs.coach) {
    if (entry.role === "user") lastServerPy = entry.serverPy ?? lastServerPy;
    if (entry.role === "coach")
      exchanges.push({ before: lastServerPy, blocks: extractCodeBlocks(entry.text) });
  }
  const qualifiedEver = new Set(logs.client.flatMap((e) => e.qualified ?? []));
  const onTimeRuns = logs.runs.filter((r) => !r.late);
  const limit = (minutes: number) => (session.timers.enabled ? minutes * 60_000 : null);

  // Part 2 can start by itself while the browser is closed; untouched, it isn't work to judge.
  // (Opened but never touched looks the same, and isn't work to judge either.)
  const part2Untouched =
    session.part2.startedAt !== null &&
    session.deliverables.serverPy.revision === 0 &&
    logs.coach.length === 0 &&
    logs.runs.length === 0;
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
    hiddenTests: hidden,
    reviewedCode: {
      code,
      note:
        session.part2.startedAt === null
          ? "Part 2 wasn't reached, so this is the untouched server.py skeleton."
          : part2Untouched
            ? "server.py was never edited, and no tests or coach questions were run in Part 2, so this is the untouched skeleton."
            : "The server.py saved at hand-in. The hidden tests ran on this code.",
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
        allPassed: onTimeRuns.filter((r) => r.total > 0 && r.passed === r.total).length,
      },
      coachRuns: logs.coachRuns.length,
      coachGate: coachGateStats(logs.coach),
      coach: {
        ...coachShare(code, exchanges),
        inserts: logs.events.filter((e) => e.type === "coach-insert").length,
        pastes: logs.events.filter((e) => e.type === "paste" && e.target === "serverPy").length,
      },
      time: {
        part1: {
          workedMs: timeWorkedMs(session, "part1"),
          limitMs: limit(session.timers.part1Minutes),
          aiWaitMs: session.aiWaitMs.part1,
        },
        part2: {
          workedMs: part2Untouched ? 0 : timeWorkedMs(session, "part2"),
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
    if (!hidden) throw new GradingError(hiddenError ?? "The hidden tests couldn't run.");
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
    const sources = evidenceSources(logs, rawClaims);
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
      testPassRate: hidden.passRate,
      hiddenTests: { passed: hidden.passed, total: hidden.total },
      coachUsed: logs.coach.some((e) => e.role === "user"),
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
    log.warn({ err: error, session: sessionId }, "grading failed; saving an incomplete grade");
    grade = {
      ...base,
      status: "incomplete",
      error:
        error instanceof GradingError
          ? error.message
          : `The AI review failed: ${(error as Error).message}`,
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
