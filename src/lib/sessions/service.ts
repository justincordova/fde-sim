import "server-only";
import { ROLE_LABELS, type Role } from "@/constants/roles";
import { ConfigError, loadRoleConfig } from "@/lib/config/store";
import { getExecutor } from "@/lib/executor";
import { childLogger } from "@/lib/logger";
import { type ChatMessage, chat, ProviderError } from "@/lib/providers";
import { type AssistantHistoryItem, answerQuestion, type Envelope } from "@/lib/roles/assistant";
import { clientTurn } from "@/lib/roles/client";
import { describeData } from "@/lib/roles/data-context";
import { contentHash } from "@/lib/scenarios/hash";
import { scenarioDir, scenarioStatus } from "@/lib/scenarios/store";
import { RUNNER_VERSION } from "../../../shared/runner.ts";
import {
  applySave,
  checkDeliverableSave,
  createSession,
  isLate,
  recordAiWait,
  recordModelUsed,
  requireActive,
  SessionRuleError,
  setStep,
  type Transition,
  transition,
} from "./engine";
import type { DeliverableName, Session } from "./schema";
import {
  allocateSessionId,
  appendLog,
  createSessionFiles,
  findUnfinishedSession,
  loadScenarioSnapshot,
  loadSession,
  readLog,
  updateSession,
  withSessionLock,
} from "./store";
import { decideInjection, type PastInjection } from "./unreliable";

const log = childLogger("session-service");
export const MAX_CHAT_MESSAGES = 200;
const PREFLIGHT_ROLES: Role[] = ["client", "assistant", "coach", "grader"];

export class PreflightError extends Error {
  readonly failures: Array<{ check: string; message: string }>;

  constructor(failures: Array<{ check: string; message: string }>) {
    super(`Pre-flight failed: ${failures.map((f) => `${f.check}: ${f.message}`).join("; ")}`);
    this.name = "PreflightError";
    this.failures = failures;
  }
}

export class UnfinishedSessionError extends Error {
  readonly sessionId: string;

  constructor(sessionId: string) {
    super("You already have an unfinished session. Resume or abandon it first.");
    this.sessionId = sessionId;
  }
}

// ─── Starting ────────────────────────────────────────────────────────────────

export interface StartInput {
  scenarioId: string;
  mode: "exam" | "practice";
  timers: { enabled: boolean; part1Minutes: number; part2Minutes: number };
  ignoreAiWait: boolean;
  unreliable: { enabled: boolean; probability: number };
}

async function preflight(roles: Session["roles"]): Promise<void> {
  const failures: Array<{ check: string; message: string }> = [];
  const executorCheck = getExecutor()
    .status()
    .then((status) => {
      if (
        status.error ||
        !status.runnerImagePresent ||
        status.runnerVersion !== status.expectedRunnerVersion
      ) {
        failures.push({
          check: "Docker",
          message: status.error ?? "The runner image is missing or out of date.",
        });
      }
    })
    .catch((error: Error) => failures.push({ check: "Docker", message: error.message }));
  const pings = PREFLIGHT_ROLES.map((role) =>
    chat({
      role,
      assignment: roles[role],
      lowEffort: true,
      system: "You are a connectivity check. Reply with exactly the word: ready",
      messages: [{ role: "user", content: "ping" }],
    }).catch((error: Error) => {
      failures.push({ check: ROLE_LABELS[role].name, message: error.message });
    })
  );
  await Promise.all([executorCheck, ...pings]);
  if (failures.length > 0) throw new PreflightError(failures);
}

export async function startSession(input: StartInput): Promise<Session> {
  const unfinished = await findUnfinishedSession();
  if (unfinished) throw new UnfinishedSessionError(unfinished.id);

  const status = await scenarioStatus(input.scenarioId);
  if (!status.playable)
    throw new SessionRuleError("scenario", "This scenario hasn't passed validation yet.");
  const config = await loadRoleConfig();
  if (!config)
    throw new ConfigError("No AI provider is configured yet. Open Settings to set one up.");

  await preflight(config.roles);

  const now = Date.now();
  const session = createSession(
    {
      id: await allocateSessionId(input.scenarioId, now),
      scenarioId: input.scenarioId,
      scenarioHash: status.hash,
      runnerVersion: RUNNER_VERSION,
      mode: input.mode,
      timers: input.timers,
      ignoreAiWait: input.ignoreAiWait,
      unreliable: input.unreliable,
      roles: config.roles,
    },
    now
  );
  await createSessionFiles(session);
  await appendLog(session.id, "events", {
    type: "started",
    at: session.createdAt,
    mode: session.mode,
  });
  log.info({ session: session.id, mode: session.mode }, "session started");
  return session;
}

// ─── Guards ──────────────────────────────────────────────────────────────────

/** Runs read the live scenario folder, so they're blocked if it changed since the session started. */
export async function assertScenarioUnchanged(session: Session) {
  const current = await contentHash(scenarioDir(session.scenarioId));
  if (current !== session.scenarioHash) {
    throw new SessionRuleError(
      "scenario_changed",
      "This scenario changed on disk since the session started. Restore it, or abandon the session."
    );
  }
}

const pending = globalThis as unknown as { fdeSimPendingChats?: Set<string> };

/** One in-flight request per session and chat; the UI disables sending while waiting. */
async function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
  pending.fdeSimPendingChats ??= new Set();
  if (pending.fdeSimPendingChats.has(key)) {
    throw new SessionRuleError("busy", "Still waiting for the previous reply.");
  }
  pending.fdeSimPendingChats.add(key);
  try {
    return await fn();
  } finally {
    pending.fdeSimPendingChats.delete(key);
  }
}

// ─── Client chat ─────────────────────────────────────────────────────────────

export interface ClientLogEntry {
  role: "user" | "client" | "error";
  text: string;
  at: string;
  late?: boolean;
  qualified?: string[];
  disclosed?: string[];
  waitMs?: number;
}

export function toConversation(entries: ClientLogEntry[]): ChatMessage[] {
  return entries
    .filter((e) => e.role !== "error")
    .map((e) => ({
      role: e.role === "user" ? ("user" as const) : ("assistant" as const),
      content: e.text,
    }));
}

function noteModels(session: Session, role: Role, models: string[]): Session {
  return models.reduce((s, m) => recordModelUsed(s, role, m), session);
}

export async function sendClientMessage(id: string, text: string) {
  return exclusive(`${id}:client`, async () => {
    const sentAt = new Date().toISOString();
    const session = await withSessionLock(id, async () => {
      const s = await loadSession(id);
      requireActive(s, "part1", "client");
      const entries = await readLog<ClientLogEntry>(id, "client");
      if (entries.filter((e) => e.role !== "error").length >= MAX_CHAT_MESSAGES) {
        throw new SessionRuleError(
          "limit",
          `This chat reached its limit of ${MAX_CHAT_MESSAGES} messages.`
        );
      }
      await appendLog(id, "client", { role: "user", text, at: sentAt } satisfies ClientLogEntry);
      return s;
    });

    const scenario = await loadScenarioSnapshot(id);
    const conversation = toConversation(await readLog<ClientLogEntry>(id, "client"));
    let turn: Awaited<ReturnType<typeof clientTurn>>;
    try {
      turn = await clientTurn({
        scenario,
        conversation,
        disclosedIds: session.disclosedFactIds,
        assignment: session.roles.client,
      });
    } catch (error) {
      if (error instanceof ProviderError) {
        await appendLog(id, "client", {
          role: "error",
          text: error.message,
          at: new Date().toISOString(),
        });
      }
      throw error;
    }

    return updateSession(id, async (s, now) => {
      const late = isLate(s, "part1", now);
      await appendLog(id, "client", {
        role: "client",
        text: turn.reply,
        at: new Date(now).toISOString(),
        late,
        qualified: turn.qualified,
        disclosed: turn.disclosed,
        waitMs: turn.waitMs,
      } satisfies ClientLogEntry);
      let next = noteModels(
        recordAiWait(s, "part1", turn.waitMs),
        "client",
        turn.models.map((m) => m.model)
      );
      if (!late) {
        next = {
          ...next,
          disclosedFactIds: [...new Set([...next.disclosedFactIds, ...turn.disclosed])],
        };
      }
      return next;
    });
  });
}

// ─── Data assistant ──────────────────────────────────────────────────────────

export interface AssistantLogEntry {
  question: string;
  askedAt: string;
  answeredAt: string;
  code: string | null;
  explanation: string | null;
  envelope: Envelope | null;
  error: string | null;
  attempts: number;
  isCountQuestion: boolean;
  late: boolean;
  waitMs: number;
  /** Server-only: never sent to the browser before grading. */
  naiveCode: string | null;
  naiveExplanation: string | null;
  /** The naive code's run, when unreliable mode ran it. Server-only. */
  naiveEnvelope?: Envelope | null;
  /**
   * Unreliable mode injected an error: `code`, `explanation` and `envelope` above are the
   * naive ones the user saw, and the honest ones are kept here. Server-only.
   */
  injected?: boolean;
  honestCode?: string | null;
  honestExplanation?: string | null;
  honestEnvelope?: Envelope | null;
}

function resultText(envelope: Envelope | null): string | null {
  return envelope?.status === "ok" ? envelope.result.text : null;
}

export function scalarOf(envelope: Envelope | null | undefined): number | null {
  return envelope?.status === "ok" ? envelope.result.scalar : null;
}

/** Errors injected so far, with both values. */
export function pastInjections(entries: AssistantLogEntry[]): PastInjection[] {
  return entries.flatMap((e) => {
    const honest = scalarOf(e.honestEnvelope);
    const naive = scalarOf(e.envelope);
    return e.injected && honest !== null && naive !== null
      ? [{ honestValue: honest, naiveValue: naive }]
      : [];
  });
}

export async function askAssistant(id: string, question: string) {
  return exclusive(`${id}:assistant`, async () => {
    const askedAt = new Date().toISOString();
    const session = await withSessionLock(id, async () => {
      const s = await loadSession(id);
      requireActive(s, "part1", "assistant");
      const entries = await readLog<AssistantLogEntry>(id, "assistant");
      if (entries.length * 2 >= MAX_CHAT_MESSAGES) {
        throw new SessionRuleError(
          "limit",
          `This chat reached its limit of ${MAX_CHAT_MESSAGES} messages.`
        );
      }
      await assertScenarioUnchanged(s);
      return s;
    });

    // The model always sees its honest answers, so re-checking a number gets the honest result.
    const history: AssistantHistoryItem[] = (await readLog<AssistantLogEntry>(id, "assistant")).map(
      (e) => ({
        question: e.question,
        code: e.injected ? (e.honestCode ?? null) : e.code,
        resultText: resultText(e.injected ? (e.honestEnvelope ?? null) : e.envelope),
      })
    );
    const result = await answerQuestion({
      sessionId: id,
      scenarioId: session.scenarioId,
      question,
      history,
      dataDescription: await describeData(session.scenarioId),
      assignment: session.roles.assistant,
      wantNaive: session.unreliable.enabled,
    });

    return updateSession(id, async (s, now) => {
      const answer = result.answer;
      let entry: AssistantLogEntry = {
        question,
        askedAt,
        answeredAt: new Date(now).toISOString(),
        code: answer?.code ?? null,
        explanation: answer?.explanation ?? null,
        envelope: result.envelope,
        error: result.error,
        attempts: result.attempts.length,
        isCountQuestion: answer?.isCountQuestion ?? false,
        late: isLate(s, "part1", now),
        waitMs: result.waitMs,
        naiveCode: answer?.naiveCode ?? null,
        naiveExplanation: answer?.naiveExplanation ?? null,
        naiveEnvelope: result.naive?.envelope ?? null,
      };
      const decision = decideInjection({
        enabled: s.unreliable.enabled,
        isCountQuestion: entry.isCountQuestion,
        honest: result.error ? null : scalarOf(result.envelope),
        naive: scalarOf(result.naive?.envelope),
        past: pastInjections(await readLog<AssistantLogEntry>(id, "assistant")),
        probability: s.unreliable.probability,
        roll: Math.random(),
      });
      if (decision.inject && answer?.naiveCode) {
        entry = {
          ...entry,
          injected: true,
          honestCode: entry.code,
          honestExplanation: entry.explanation,
          honestEnvelope: entry.envelope,
          code: answer.naiveCode,
          explanation: answer.naiveExplanation ?? entry.explanation,
          envelope: result.naive?.envelope ?? null,
        };
        log.info(
          { session: id, honest: scalarOf(entry.honestEnvelope), naive: scalarOf(entry.envelope) },
          "injected an assistant error"
        );
      }
      await appendLog(id, "assistant", entry as unknown as Record<string, unknown>);
      return noteModels(recordAiWait(s, "part1", result.waitMs), "assistant", result.models);
    });
  });
}

// ─── Deliverables, steps, transitions, events ────────────────────────────────

export async function saveDeliverable(
  id: string,
  name: DeliverableName,
  save: { text: string; baseRevision: number; tabId: string; createdAt: number }
) {
  return updateSession(id, (s, now) => {
    checkDeliverableSave(s, name, now, save.createdAt);
    const deliverable = applySave(s.deliverables[name], save, now);
    return { ...s, deliverables: { ...s.deliverables, [name]: deliverable } };
  });
}

export async function changeStep(id: string, step: number) {
  const session = await updateSession(id, (s, now) => setStep(s, step, now));
  await appendLog(id, "events", { type: "step", step, at: new Date().toISOString() });
  return session;
}

export async function applyTransition(id: string, action: Transition) {
  const session = await updateSession(id, (s, now) => transition(s, action, now));
  await appendLog(id, "events", {
    type: "transition",
    action,
    state: session.state,
    at: new Date().toISOString(),
  });
  if (action === "finish" || action === "abandon") {
    getExecutor()
      .kill(id, "part2")
      .catch((error: Error) => log.warn({ err: error, session: id }, "couldn't kill Part 2 runs"));
  }
  return session;
}

export async function recordEvent(id: string, event: Record<string, unknown>) {
  await withSessionLock(id, async () => {
    await loadSession(id);
    await appendLog(id, "events", { ...event, at: new Date().toISOString() });
  });
}
