import "server-only";
import { randomUUID } from "node:crypto";
import { ROLE_LABELS, type Role } from "@/constants/roles";
import { ConfigError, loadRoleConfig, NO_PROVIDER_MESSAGE } from "@/lib/config/store";
import { getExecutor } from "@/lib/executor";
import { childLogger } from "@/lib/logger";
import { type ChatMessage, chat, ProviderError } from "@/lib/providers";
import { type AssistantHistoryItem, answerQuestion, type Envelope } from "@/lib/roles/assistant";
import { clientTurn } from "@/lib/roles/client";
import { describeData } from "@/lib/roles/data-context";
import { contentHash } from "@/lib/scenarios/hash";
import { loadScenario, scenarioDir, scenarioStatus } from "@/lib/scenarios/store";
import { renderServerPy } from "@/lib/scenarios/tool";
import { demoRoleConfig, isDemoMode } from "@/lib/setup/demo-mode";
import { RUNNER_VERSION } from "../../../shared/runner.ts";
import {
  applySave,
  beginAiCall,
  checkDeliverableSave,
  createSession,
  endAiCall,
  isLate,
  markClientRead,
  recordAiWait,
  recordModelUsed,
  requireActive,
  SessionRuleError,
  type Transition,
  transition,
} from "./engine";
import type { DeliverableName, Session, StartSessionRequest } from "./schema";
import {
  allocateSessionId,
  appendLog,
  createSessionFiles,
  findUnfinishedSession,
  loadScenarioSnapshot,
  loadSession,
  readLog,
  saveSession,
  updateSession,
  withSessionLock,
} from "./store";
import { decideInjection, type PastInjection } from "./unreliable";

const log = childLogger("session-service");
export const MAX_CHAT_MESSAGES = 200;
const PREFLIGHT_ROLES: Role[] = ["client", "assistant", "coach", "grader"];
/** Lock key for creating sessions; never a valid session id. */
const START_LOCK = "__start__";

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

export type StartInput = StartSessionRequest;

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
  const config = isDemoMode() ? demoRoleConfig() : await loadRoleConfig();
  if (!config) throw new ConfigError(NO_PROVIDER_MESSAGE);

  await preflight(config.roles);

  // Pre-flight takes seconds, so check again under one global lock right before creating:
  // two starts from two tabs must not both succeed.
  return withSessionLock(START_LOCK, async () => {
    const raced = await findUnfinishedSession();
    if (raced) throw new UnfinishedSessionError(raced.id);
    return createNewSession(input, status.hash, config.roles);
  });
}

async function createNewSession(
  input: StartInput,
  scenarioHash: string,
  roles: Session["roles"]
): Promise<Session> {
  const scenario = await loadScenario(input.scenarioId);
  const now = Date.now();
  const session = createSession(
    {
      id: await allocateSessionId(input.scenarioId, now),
      scenarioId: input.scenarioId,
      scenarioHash,
      runnerVersion: RUNNER_VERSION,
      timers: scenario.timers,
      unreliable: input.unreliable,
      roles,
      serverPy: renderServerPy(scenario.tool),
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
  /** The client sent this without being asked (the scenario's late message). */
  unprompted?: boolean;
}

/**
 * The client chat as model messages. Back-to-back client messages (an unprompted one next to
 * a reply) are joined, and a chat that opens with the client gets a short user turn first, so
 * the roles always alternate and start with the user.
 */
export function toConversation(entries: ClientLogEntry[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const e of entries) {
    if (e.role === "error") continue;
    const role = e.role === "user" ? ("user" as const) : ("assistant" as const);
    const last = messages.at(-1);
    if (last?.role === role) last.content = `${last.content}\n\n${e.text}`;
    else messages.push({ role, content: e.text });
  }
  if (messages[0]?.role === "assistant") {
    messages.unshift({ role: "user", content: "(The consultant opened the chat.)" });
  }
  return messages;
}

function noteModels(session: Session, role: Role, models: string[]): Session {
  return models.reduce((s, m) => recordModelUsed(s, role, m), session);
}

/** Starts tracking an AI call on the session (only with "Don't count AI waits"). Call inside the lock. */
export async function trackAiCall(session: Session, part: "part1" | "part2"): Promise<string> {
  const callId = randomUUID();
  if (session.ignoreAiWait) await saveSession(beginAiCall(session, part, callId, Date.now()));
  return callId;
}

/** Stops tracking an AI call that failed. */
export async function untrackAiCall(id: string, callId: string) {
  await updateSession(id, (s) => endAiCall(s, callId)).catch((error: Error) =>
    log.warn({ err: error, session: id }, "couldn't clear a pending AI call")
  );
}

export function failureMessage(error: unknown): string {
  return error instanceof ProviderError
    ? error.message
    : `Something went wrong: ${(error as Error).message}`;
}

export async function sendClientMessage(id: string, text: string) {
  return exclusive(`${id}:client`, async () => {
    const sentAt = new Date().toISOString();
    const { session, callId, conversation } = await withSessionLock(id, async () => {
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
      // Replying means the chat was read.
      const read = markClientRead(s);
      if (read !== s) await saveSession(read);
      // Read under the lock, so a late message delivered by a poll during the AI call can't land
      // between this message and the reply in what the client model sees.
      return {
        session: read,
        callId: await trackAiCall(read, "part1"),
        conversation: toConversation(await readLog<ClientLogEntry>(id, "client")),
      };
    });

    let turn: Awaited<ReturnType<typeof clientTurn>>;
    try {
      const scenario = await loadScenarioSnapshot(id);
      turn = await clientTurn({
        scenario,
        conversation,
        disclosedIds: session.disclosedFactIds,
        lateMessageSent: session.lateMessageDeliveredAt !== null,
        assignment: session.roles.client,
      });
    } catch (error) {
      // Untracked first, so a failing log write can't leave the call pending.
      await untrackAiCall(id, callId);
      await appendLog(id, "client", {
        role: "error",
        text: failureMessage(error),
        at: new Date().toISOString(),
      }).catch((logError) => log.warn({ err: logError, session: id }, "couldn't log a failure"));
      throw error;
    }

    return updateSession(id, async (s, now) => {
      // The wait is applied first, so with "Don't count AI waits" a reply that arrives after
      // the original deadline can still count.
      let next = recordAiWait(endAiCall(s, callId), "part1", turn.waitMs);
      const late = isLate(next, "part1", now);
      await appendLog(id, "client", {
        role: "client",
        text: turn.reply,
        at: new Date(now).toISOString(),
        late,
        qualified: turn.qualified,
        disclosed: turn.disclosed,
        waitMs: turn.waitMs,
      } satisfies ClientLogEntry);
      next = noteModels(
        next,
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
    const { session, callId } = await withSessionLock(id, async () => {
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
      return { session: s, callId: await trackAiCall(s, "part1") };
    });

    let result: Awaited<ReturnType<typeof answerQuestion>>;
    try {
      // The model always sees its honest answers, so re-checking a number gets the honest result.
      const history: AssistantHistoryItem[] = (
        await readLog<AssistantLogEntry>(id, "assistant")
      ).map((e) => ({
        question: e.question,
        code: e.injected ? (e.honestCode ?? null) : e.code,
        resultText: resultText(e.injected ? (e.honestEnvelope ?? null) : e.envelope),
      }));
      result = await answerQuestion({
        sessionId: id,
        scenarioId: session.scenarioId,
        question,
        history,
        dataDescription: await describeData(session.scenarioId),
        assignment: session.roles.assistant,
        wantNaive: session.unreliable.enabled,
      });
    } catch (error) {
      await untrackAiCall(id, callId);
      // Logged as an answer with an error, so the question isn't left without a reply.
      await appendLog(id, "assistant", {
        question,
        askedAt,
        answeredAt: new Date().toISOString(),
        code: null,
        explanation: null,
        envelope: null,
        error: failureMessage(error),
        attempts: 0,
        isCountQuestion: false,
        late: false,
        waitMs: 0,
        naiveCode: null,
        naiveExplanation: null,
      } satisfies AssistantLogEntry).catch((logError) =>
        log.warn({ err: logError, session: id }, "couldn't log a failure")
      );
      throw error;
    }

    return updateSession(id, async (current, now) => {
      const s = recordAiWait(endAiCall(current, callId), "part1", result.waitMs);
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
      return noteModels(s, "assistant", result.models);
    });
  });
}

// ─── Deliverables, transitions, events ────────────────────────────────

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

/** Clears the unread flag once the user has seen the client's unprompted message. */
export async function markClientMessagesRead(id: string) {
  return updateSession(id, (s) => markClientRead(s));
}

export async function applyTransition(id: string, action: Transition) {
  let changed = false;
  const session = await updateSession(id, (s, now) => {
    const next = transition(s, action, now);
    changed = next.state !== s.state || next.pausedAt !== s.pausedAt;
    return next;
  });
  // A repeated action (a double click) changed nothing, so there's nothing to log or stop.
  if (!changed) return session;
  await appendLog(id, "events", {
    type: "transition",
    action,
    state: session.state,
    at: new Date().toISOString(),
  });
  if (action === "finish" || action === "abandon") {
    getExecutor()
      .kill(id, "tests")
      .catch((error: Error) => log.warn({ err: error, session: id }, "couldn't kill Part 2 runs"));
  }
  return session;
}

export async function recordEvent(id: string, event: Record<string, unknown>) {
  await withSessionLock(id, async () => {
    const s = await loadSession(id);
    if (s.pausedAt) throw new SessionRuleError("paused", "The session is paused.");
    if (s.state === "finished" || s.state === "abandoned") {
      throw new SessionRuleError("time", "The session is over.");
    }
    await appendLog(id, "events", { ...event, at: new Date().toISOString() });
  });
}
