import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseCsv } from "@/lib/csv";
import { getExecutor } from "@/lib/executor";
import { childLogger } from "@/lib/logger";
import { coachReply, type LastRun } from "@/lib/roles/coach";
import { describeData } from "@/lib/roles/data-context";
import { TIMEOUT_BOUNDS } from "../../../shared/runner.ts";
import {
  endAiCall,
  isLate,
  recordAiWait,
  recordModelUsed,
  requireActive,
  SessionRuleError,
} from "./engine";
import {
  assertScenarioUnchanged,
  failureMessage,
  MAX_CHAT_MESSAGES,
  trackAiCall,
  untrackAiCall,
} from "./service";
import {
  appendLog,
  loadScenarioSnapshot,
  loadSession,
  readLog,
  sessionDir,
  updateSession,
  withSessionLock,
} from "./store";

const log = childLogger("part2");
export const PART2_RUN_TIMEOUT_MS = TIMEOUT_BOUNDS.part2.default;
const PREVIEW_ROWS = 20;
const SAFE_OUTPUT = /^output\/(?:[A-Za-z0-9._-]+\/){0,3}[A-Za-z0-9._-]+$/;

export interface RunLogEntry {
  n: number;
  startedAt: string;
  finishedAt: string;
  exitCode: number | null;
  killReason: string | null;
  late: boolean;
  outputFiles: string[];
  outputMeta: Array<{ path: string; size: number; mtimeMs: number }>;
  outputTooLarge: boolean;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
}

export interface OutputPreview {
  path: string;
  size: number;
  csv: { columns: string[]; rowCount: number; rows: string[][] } | null;
}

export interface RunDetail extends RunLogEntry {
  code: string;
  stdout: string;
  stderr: string;
  outputs: OutputPreview[];
}

const running = globalThis as unknown as { fdeSimPart2Running?: Set<string> };

function runDir(sessionId: string, n: number) {
  return path.join(sessionDir(sessionId), "runs", String(n));
}

function preview(filePath: string, content: Buffer): OutputPreview["csv"] {
  if (!filePath.toLowerCase().endsWith(".csv")) return null;
  try {
    const parsed = parseCsv(content.toString("utf8"));
    return {
      columns: parsed.header,
      rowCount: parsed.rows.length,
      rows: parsed.rows.slice(0, PREVIEW_ROWS),
    };
  } catch {
    return null;
  }
}

/**
 * Runs main.py in a fresh container. Runs are serialized per session, every finished run is
 * snapshotted to runs/<n>/ (which no container can see), and runs ending after the Part 2
 * deadline are marked late so grading ignores them.
 */
export async function runMainPy(sessionId: string, code: string): Promise<RunDetail> {
  running.fdeSimPart2Running ??= new Set();
  if (running.fdeSimPart2Running.has(sessionId)) {
    throw new SessionRuleError("busy", "A run is already in progress.");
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

    // Kill the run at the Part 2 deadline. The deadline can move while the run is going (a
    // pause, or "Don't count AI waits"), so it's re-read when the timer fires.
    let deadlineKill: ReturnType<typeof setTimeout> | null = null;
    let runDone = false;
    const scheduleKill = (deadline: string | null) => {
      if (!deadline || runDone) return;
      const untilDeadline = Date.parse(deadline) - Date.now();
      if (untilDeadline > PART2_RUN_TIMEOUT_MS + 5_000) return;
      deadlineKill = setTimeout(
        async () => {
          const current = await withSessionLock(sessionId, () => loadSession(sessionId)).catch(
            () => null
          );
          if (runDone) return;
          const stillDue =
            current === null ||
            current.state !== "part2" ||
            (!current.pausedAt &&
              current.part2.deadline !== null &&
              Date.parse(current.part2.deadline) <= Date.now());
          if (stillDue) {
            await getExecutor()
              .kill(sessionId, "part2")
              .catch(() => undefined);
          } else if (!current.pausedAt) {
            scheduleKill(current.part2.deadline);
          } else {
            // Paused: check again shortly; resuming moves the deadline later.
            setTimeout(() => scheduleKill(current.part2.deadline), 1_000).unref?.();
          }
        },
        Math.max(0, untilDeadline)
      );
    };
    scheduleKill(session.part2.deadline);
    let result: Awaited<ReturnType<ReturnType<typeof getExecutor>["run"]>>;
    try {
      result = await getExecutor().run({
        type: "part2",
        sessionId,
        scenarioId: session.scenarioId,
        code,
        timeoutMs: PART2_RUN_TIMEOUT_MS,
      });
    } finally {
      runDone = true;
      if (deadlineKill) clearTimeout(deadlineKill);
    }

    return await withSessionLock(sessionId, async () => {
      const now = Date.now();
      const s = await loadSession(sessionId, now);
      const killedAtDeadline = result.killReason === "deadline";
      const late = killedAtDeadline || isLate(s, "part2", now);
      const dir = runDir(sessionId, n);
      await mkdir(path.join(dir, "output"), { recursive: true });
      await writeFile(path.join(dir, "main.py"), code);
      await writeFile(path.join(dir, "stdout.txt"), result.stdout);
      await writeFile(path.join(dir, "stderr.txt"), result.stderr);

      const outputs: OutputPreview[] = [];
      const meta: RunLogEntry["outputMeta"] = [];
      for (const file of result.outputs) {
        if (!SAFE_OUTPUT.test(file.path) || file.path.split("/").includes("..")) {
          log.warn({ session: sessionId, path: file.path }, "skipping unsafe output path");
          continue;
        }
        const content = Buffer.from(file.contentBase64, "base64");
        const target = path.join(dir, file.path);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, content);
        meta.push({ path: file.path, size: file.size, mtimeMs: file.mtimeMs });
        outputs.push({ path: file.path, size: file.size, csv: preview(file.path, content) });
      }

      const entry: RunLogEntry = {
        n,
        startedAt,
        finishedAt: new Date(now).toISOString(),
        exitCode: result.exitCode,
        killReason: result.killReason,
        late,
        outputFiles: meta.map((m) => m.path),
        outputMeta: meta,
        outputTooLarge: result.outputTooLarge,
        stdoutTruncated: result.stdoutTruncated,
        stderrTruncated: result.stderrTruncated,
      };
      await writeFile(path.join(dir, "meta.json"), `${JSON.stringify(entry, null, 2)}\n`);
      await appendLog(sessionId, "runs", entry as unknown as Record<string, unknown>);
      return { ...entry, code, stdout: result.stdout, stderr: result.stderr, outputs };
    });
  } finally {
    running.fdeSimPart2Running.delete(sessionId);
  }
}

export async function readRun(sessionId: string, n: number): Promise<RunDetail> {
  const dir = runDir(sessionId, n);
  let entry: RunLogEntry;
  try {
    entry = JSON.parse(await readFile(path.join(dir, "meta.json"), "utf8")) as RunLogEntry;
  } catch {
    throw new SessionRuleError("not_found", `Run ${n} doesn't exist.`);
  }
  const outputs: OutputPreview[] = [];
  for (const m of entry.outputMeta) {
    const content = await readFile(path.join(dir, m.path)).catch(() => Buffer.alloc(0));
    outputs.push({ path: m.path, size: m.size, csv: preview(m.path, content) });
  }
  return {
    ...entry,
    code: await readFile(path.join(dir, "main.py"), "utf8").catch(() => ""),
    stdout: await readFile(path.join(dir, "stdout.txt"), "utf8").catch(() => ""),
    stderr: await readFile(path.join(dir, "stderr.txt"), "utf8").catch(() => ""),
    outputs,
  };
}

// ─── Coach ───────────────────────────────────────────────────────────────────

export interface CoachLogEntry {
  role: "user" | "coach" | "error";
  text: string;
  at: string;
  late?: boolean;
  /** The main.py the user had when asking, used to credit only the lines the coach added. */
  mainPy?: string;
  waitMs?: number;
}

const coachPending = globalThis as unknown as { fdeSimCoachPending?: Set<string> };

export async function askCoach(sessionId: string, message: string, mainPy: string) {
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
        mainPy,
      } satisfies CoachLogEntry);
      return { session: s, callId: await trackAiCall(s, "part2") };
    });

    const runs = await readLog<RunLogEntry>(sessionId, "runs");
    const last = runs.at(-1);
    let lastRun: LastRun | null = null;
    if (last) {
      const detail = await readRun(sessionId, last.n);
      lastRun = {
        n: last.n,
        exitCode: last.exitCode,
        killReason: last.killReason,
        stdout: detail.stdout,
        stderr: detail.stderr,
        outputFiles: last.outputFiles,
      };
    }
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
        mainPy,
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
