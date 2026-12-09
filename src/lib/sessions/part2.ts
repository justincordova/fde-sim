import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getExecutor } from "@/lib/executor";
import {
  parseLint,
  parseToolEnvelope,
  type ScoredRun,
  scoreToolRun,
  type TestCaseResult,
} from "@/lib/grading/tool-compare";
import { coachReply, type LastTestRun } from "@/lib/roles/coach";
import { describeData } from "@/lib/roles/data-context";
import type { JsonValue, ToolTest } from "@/lib/scenarios/schema";
import { readDataFiles } from "@/lib/scenarios/store";
import { buildSampleTests, SAMPLE_TESTS_PATH, SERVER_PY } from "@/lib/scenarios/tool";
import {
  type LintResult,
  type RunResult,
  type TestSuite,
  TIMEOUT_BOUNDS,
} from "../../../shared/runner.ts";
import {
  DELIVERABLE_GRACE_MS,
  endAiCall,
  isLate,
  recordAiWait,
  recordModelUsed,
  requireActive,
  SessionRuleError,
} from "./engine";
import type { HiddenTests, Session } from "./schema";
import {
  assertScenarioUnchanged,
  failureMessage,
  MAX_CHAT_MESSAGES,
  trackAiCall,
  untrackAiCall,
} from "./service";
import {
  appendLog,
  loadAnswerKeySnapshot,
  loadScenarioSnapshot,
  loadSession,
  readLog,
  sessionDir,
  updateSession,
  withSessionLock,
} from "./store";

export const SAMPLE_TESTS_TIMEOUT_MS = TIMEOUT_BOUNDS.tests.default;
export const HIDDEN_TESTS_TIMEOUT_MS = 90_000;
export const LINT_TIMEOUT_MS = TIMEOUT_BOUNDS.lint.default;

/** One "Run sample tests", as logged in runs.jsonl. Graders use these as evidence of checking work. */
export interface TestRunLogEntry {
  n: number;
  startedAt: string;
  finishedAt: string;
  late: boolean;
  killReason: string | null;
  lint: LintResult | null;
  passed: number;
  total: number;
  /** Why no case could run (import error, crash, timeout), if that's what happened. */
  runError: string | null;
  cases: TestCaseResult[];
}

/** A sample case with its expected and actual results. Samples are public, so both are shown. */
export interface SampleCaseResult extends TestCaseResult {
  expected: JsonValue;
  /** What the tool returned, or null when it raised or timed out. */
  actual: unknown;
}

export interface TestRunDetail extends Omit<TestRunLogEntry, "cases"> {
  cases: SampleCaseResult[];
  code: string;
  /** What server.py printed while the tests ran, cut to a few KB. */
  printed: string;
}

const running = globalThis as unknown as { fdeSimPart2Running?: Set<string> };

function runDir(sessionId: string, n: number) {
  return path.join(sessionDir(sessionId), "runs", String(n));
}

async function sampleTests(sessionId: string): Promise<ToolTest[]> {
  return (await loadAnswerKeySnapshot(sessionId)).tests.filter((t) => t.sample);
}

/**
 * Kills the session's test runs when the Part 2 deadline passes. The deadline can move while a
 * run is going (a pause, or "Don't count AI waits"), so it's re-read when the timer fires.
 * Returns a function that cancels the timer.
 */
function killAtDeadline(sessionId: string, deadline: string | null): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;
  const schedule = (at: string | null) => {
    if (!at || done) return;
    const untilDeadline = Date.parse(at) - Date.now();
    if (untilDeadline > SAMPLE_TESTS_TIMEOUT_MS + 5_000) return;
    timer = setTimeout(
      async () => {
        const current = await withSessionLock(sessionId, () => loadSession(sessionId)).catch(
          () => null
        );
        if (done) return;
        const stillDue =
          current === null ||
          current.state !== "part2" ||
          (!current.pausedAt &&
            current.part2.deadline !== null &&
            Date.parse(current.part2.deadline) <= Date.now());
        if (stillDue) {
          await getExecutor()
            .kill(sessionId, "tests")
            .catch(() => undefined);
        } else if (!current.pausedAt) {
          schedule(current.part2.deadline);
        } else {
          // Paused: check again shortly; resuming moves the deadline later.
          setTimeout(() => schedule(current.part2.deadline), 1_000).unref?.();
        }
      },
      Math.max(0, untilDeadline)
    );
  };
  schedule(deadline);
  return () => {
    done = true;
    if (timer) clearTimeout(timer);
  };
}

async function runTests(
  session: Session,
  code: string,
  suite: TestSuite,
  timeoutMs: number
): Promise<RunResult> {
  return getExecutor().run({
    type: "tests",
    suite,
    sessionId: session.id,
    scenarioId: session.scenarioId,
    code,
    timeoutMs,
  });
}

function withResults(
  scored: ScoredRun,
  tests: ToolTest[],
  outcomes: Map<string, unknown>
): SampleCaseResult[] {
  return scored.cases.map((c) => ({
    ...c,
    expected: tests.find((t) => t.name === c.name)?.expected ?? null,
    actual: outcomes.get(c.name) ?? null,
  }));
}

/**
 * "Run sample tests": imports the given server.py in a fresh container and calls the tool on
 * each sample case. Runs are serialized per session, each is saved to runs/<n>/ (which no
 * container can see) and logged, and runs ending after the Part 2 deadline are marked late.
 * The browser saves server.py first, so the snapshot matches what's saved.
 */
export async function runSampleTests(sessionId: string, code: string): Promise<TestRunDetail> {
  running.fdeSimPart2Running ??= new Set();
  if (running.fdeSimPart2Running.has(sessionId)) {
    throw new SessionRuleError("busy", "Tests are already running.");
  }
  running.fdeSimPart2Running.add(sessionId);
  try {
    const { session, n } = await withSessionLock(sessionId, async () => {
      const s = await loadSession(sessionId);
      requireActive(s, "part2", "editor");
      await assertScenarioUnchanged(s);
      return { session: s, n: s.runCount + 1 };
    });
    await updateSession(sessionId, (s) => ({ ...s, runCount: Math.max(s.runCount, n) }));
    const startedAt = new Date().toISOString();
    const tests = await sampleTests(sessionId);

    const cancelKill = killAtDeadline(sessionId, session.part2.deadline);
    let result: RunResult;
    try {
      result = await runTests(session, code, "sample", SAMPLE_TESTS_TIMEOUT_MS);
    } finally {
      cancelKill();
    }
    const envelope = parseToolEnvelope(result.stdout);
    const scored = scoreToolRun(envelope, tests, result);
    const outcomes = new Map((envelope?.cases ?? []).map((c) => [c.name, c.result]));

    return await withSessionLock(sessionId, async () => {
      const now = Date.now();
      const s = await loadSession(sessionId, now);
      const entry: TestRunLogEntry = {
        n,
        startedAt,
        finishedAt: new Date(now).toISOString(),
        late: result.killReason === "deadline" || isLate(s, "part2", now),
        killReason: result.killReason,
        lint: envelope?.lint ?? null,
        passed: scored.passed,
        total: scored.total,
        runError: scored.runError,
        cases: scored.cases,
      };
      const detail: TestRunDetail = {
        ...entry,
        cases: withResults(scored, tests, outcomes),
        code,
        printed: envelope?.printed ?? "",
      };
      const dir = runDir(sessionId, n);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, SERVER_PY), code);
      await writeFile(path.join(dir, "meta.json"), `${JSON.stringify(entry, null, 2)}\n`);
      await writeFile(path.join(dir, "detail.json"), `${JSON.stringify(detail)}\n`);
      await appendLog(sessionId, "runs", entry as unknown as Record<string, unknown>);
      return detail;
    });
  } finally {
    running.fdeSimPart2Running.delete(sessionId);
  }
}

export async function readTestRun(sessionId: string, n: number): Promise<TestRunDetail> {
  try {
    const raw = await readFile(path.join(runDir(sessionId, n), "detail.json"), "utf8");
    return JSON.parse(raw) as TestRunDetail;
  } catch {
    throw new SessionRuleError("not_found", `Run ${n} doesn't exist.`);
  }
}

/** "No problems Python would stop on", or the first syntax error with its line. Not logged. */
export async function lintServerPy(sessionId: string, code: string): Promise<LintResult> {
  const session = await withSessionLock(sessionId, async () => {
    const s = await loadSession(sessionId);
    requireActive(s, "part2", "editor");
    return s;
  });
  const result = await getExecutor().run({
    type: "lint",
    sessionId,
    scenarioId: session.scenarioId,
    code,
    timeoutMs: LINT_TIMEOUT_MS,
  });
  const lint = parseLint(result.stdout);
  if (!lint) throw new Error(`The lint check failed: ${result.stderr.trim().slice(-300)}`);
  return lint;
}

/** tests/sample.json for the session: the sample cases' inputs and expected results. */
export async function sampleTestsFile(session: Session) {
  const scenario = await loadScenarioSnapshot(session.id);
  return buildSampleTests(
    scenario.tool,
    await sampleTests(session.id),
    await readDataFiles(session.scenarioId)
  );
}

export interface WorkspaceFile {
  path: string;
  editable: boolean;
  /** Null for server.py: its text is the serverPy deliverable, which has its own revisions. */
  content: string | null;
}

/**
 * The Part 2 workspace: server.py (editable), tests/sample.json and data/*.csv (read-only).
 * Available once Part 2 has started.
 */
export async function workspaceFiles(sessionId: string): Promise<WorkspaceFile[]> {
  const session = await withSessionLock(sessionId, () => loadSession(sessionId));
  if (session.part2.startedAt === null)
    throw new SessionRuleError("state", "The Part 2 files open when Part 2 starts.");
  const sample = await sampleTestsFile(session);
  const data = await readDataFiles(session.scenarioId);
  return [
    { path: SERVER_PY, editable: session.state === "part2", content: null },
    { path: SAMPLE_TESTS_PATH, editable: false, content: `${JSON.stringify(sample, null, 2)}\n` },
    ...data.map((f) => ({ path: `data/${f.name}`, editable: false, content: f.content })),
  ];
}

// ─── Hidden tests ────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function hiddenRecord(scored: ScoredRun): HiddenTests {
  return {
    ranAt: new Date().toISOString(),
    passed: scored.passed,
    total: scored.total,
    cases: scored.cases.map((c) => ({ name: c.name, pass: c.pass, reason: c.reason })),
    error: scored.runError,
  };
}

/**
 * Runs the hidden tests on the server.py saved at hand-in (or when the clock ran out) and
 * records the result on the session, once. Waits out the save grace period first, so a save
 * made just before the deadline is the one tested. Throws when the executor is unavailable or
 * the scenario changed on disk, recording nothing, so a later grade can try again.
 */
export async function ensureHiddenTests(sessionId: string): Promise<HiddenTests> {
  let session = await withSessionLock(sessionId, () => loadSession(sessionId));
  if (session.hiddenTests) return session.hiddenTests;
  if (session.state !== "finished" && session.state !== "abandoned")
    throw new SessionRuleError("state", "Hidden tests run once the session is over.");
  const tests = (await loadAnswerKeySnapshot(sessionId)).tests.filter((t) => !t.sample);

  let record: HiddenTests;
  if (session.part2.startedAt === null) {
    record = hiddenRecord(
      scoreToolRun(null, tests, { exitCode: null, killReason: null, stderr: "" })
    );
    record = {
      ...record,
      error: "Part 2 wasn't reached.",
      cases: record.cases.map((c) => ({ ...c, reason: "Part 2 wasn't reached." })),
    };
  } else {
    const endedAt = Date.parse(session.part2.endedAt ?? session.finishedAt ?? "");
    const wait = Number.isFinite(endedAt) ? endedAt + DELIVERABLE_GRACE_MS - Date.now() : 0;
    if (wait > 0) await sleep(wait);
    session = await withSessionLock(sessionId, () => loadSession(sessionId));
    if (session.hiddenTests) return session.hiddenTests;
    await assertScenarioUnchanged(session);
    const code = session.deliverables.serverPy.text;
    let result = await runTests(session, code, "hidden", HIDDEN_TESTS_TIMEOUT_MS);
    // A kill sent at the deadline can race a run started right after it.
    if (result.killReason === "deadline")
      result = await runTests(session, code, "hidden", HIDDEN_TESTS_TIMEOUT_MS);
    record = hiddenRecord(scoreToolRun(parseToolEnvelope(result.stdout), tests, result));
  }
  const saved = await updateSession(sessionId, (s) =>
    s.hiddenTests ? s : { ...s, hiddenTests: record }
  );
  return saved.hiddenTests ?? record;
}

// ─── Coach ───────────────────────────────────────────────────────────────────

export interface CoachLogEntry {
  role: "user" | "coach" | "error";
  text: string;
  at: string;
  late?: boolean;
  /** The server.py the user had when asking, used to credit only the lines the coach added. */
  serverPy?: string;
  waitMs?: number;
}

const coachPending = globalThis as unknown as { fdeSimCoachPending?: Set<string> };

export async function askCoach(sessionId: string, message: string, serverPy: string) {
  coachPending.fdeSimCoachPending ??= new Set();
  if (coachPending.fdeSimCoachPending.has(sessionId)) {
    throw new SessionRuleError("busy", "Still waiting for the coach's previous reply.");
  }
  coachPending.fdeSimCoachPending.add(sessionId);
  try {
    const { session, callId } = await withSessionLock(sessionId, async () => {
      const s = await loadSession(sessionId);
      requireActive(s, "part2", "coach");
      const entries = await readLog<CoachLogEntry>(sessionId, "coach");
      if (entries.filter((e) => e.role !== "error").length >= MAX_CHAT_MESSAGES) {
        throw new SessionRuleError(
          "limit",
          `This chat reached its limit of ${MAX_CHAT_MESSAGES} messages.`
        );
      }
      await appendLog(sessionId, "coach", {
        role: "user",
        text: message,
        at: new Date().toISOString(),
        serverPy,
      } satisfies CoachLogEntry);
      return { session: s, callId: await trackAiCall(s, "part2") };
    });

    const last = (await readLog<TestRunLogEntry>(sessionId, "runs")).at(-1);
    const lastRun: LastTestRun | null = last
      ? {
          n: last.n,
          lint: last.lint,
          passed: last.passed,
          total: last.total,
          runError: last.runError,
          cases: last.cases,
        }
      : null;
    const conversation = (await readLog<CoachLogEntry>(sessionId, "coach"))
      .filter((e) => e.role !== "error")
      .map((e) => ({
        role: e.role === "user" ? ("user" as const) : ("assistant" as const),
        content: e.text,
      }));

    let reply: Awaited<ReturnType<typeof coachReply>>;
    try {
      reply = await coachReply({
        scenario: await loadScenarioSnapshot(sessionId),
        plan: session.deliverables.plan.text,
        dataDescription: await describeData(session.scenarioId),
        serverPy,
        lastRun,
        conversation,
        assignment: session.roles.coach,
      });
    } catch (error) {
      await appendLog(sessionId, "coach", {
        role: "error",
        text: failureMessage(error),
        at: new Date().toISOString(),
      });
      await untrackAiCall(sessionId, callId);
      throw error;
    }

    return updateSession(sessionId, async (current, now) => {
      const s = recordAiWait(endAiCall(current, callId), "part2", reply.latencyMs);
      await appendLog(sessionId, "coach", {
        role: "coach",
        text: reply.text,
        at: new Date(now).toISOString(),
        late: isLate(s, "part2", now),
        waitMs: reply.latencyMs,
      } satisfies CoachLogEntry);
      return recordModelUsed(s, "coach", reply.modelUsed);
    });
  } finally {
    coachPending.fdeSimCoachPending.delete(sessionId);
  }
}
