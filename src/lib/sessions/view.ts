import "server-only";
import type { RenderedResult } from "@/lib/roles/assistant";
import { type PublicScenario, toPublicScenario } from "@/lib/scenarios/store";
import { type Access, access, type Checkpoint, checkpoints } from "./engine";
import type { CoachLogEntry, TestRunLogEntry } from "./part2";
import type { DeliverableName, Session } from "./schema";
import type { AssistantLogEntry, ClientLogEntry } from "./service";
import { loadScenarioSnapshot, readLog } from "./store";

export interface PublicClientMessage {
  role: "user" | "client" | "error";
  text: string;
  at: string;
  late: boolean;
  /** Sent by the client without being asked (the scenario's late message). */
  unprompted: boolean;
}

export interface PublicAssistantAnswer {
  question: string;
  askedAt: string;
  answeredAt: string;
  code: string | null;
  explanation: string | null;
  result: RenderedResult | null;
  printed: string;
  error: string | null;
  attempts: number;
  late: boolean;
}

export interface PublicCoachMessage {
  role: "user" | "coach" | "error";
  text: string;
  at: string;
  late: boolean;
  /**
   * Coach replies: the step the coach judged the question to be about, and whether the
   * explanation earned code for it. Null on other messages and older replies.
   */
  step: { n: number; explained: boolean } | null;
}

/** One sample test run. Full results (expected and actual values) come from /runs/<n>. */
export interface PublicRunSummary {
  n: number;
  startedAt: string;
  finishedAt: string;
  late: boolean;
  passed: number;
  total: number;
}

/** Hidden test results once the session is over: pass/fail and a reason, never the case names. */
export interface PublicHiddenTests {
  passed: number;
  total: number;
  cases: Array<{ pass: boolean; reason: string | null }>;
  error: string | null;
}

export interface PublicSession {
  id: string;
  scenario: PublicScenario;
  mode: Session["mode"];
  timers: Session["timers"];
  ignoreAiWait: boolean;
  state: Session["state"];
  part1: Session["part1"];
  /** When the plan and note checkpoints fall (server time), or null with timers off. */
  checkpoints: Record<Checkpoint, string | null>;
  /** The client sent a message unprompted that hasn't been seen yet. */
  clientUnread: boolean;
  part2: Session["part2"];
  part2AutoStartAt: string | null;
  pausedAt: string | null;
  access: Access;
  deliverables: Record<DeliverableName, { text: string; revision: number }>;
  client: PublicClientMessage[];
  assistant: PublicAssistantAnswer[];
  coach: PublicCoachMessage[];
  runs: PublicRunSummary[];
  /** Null until the session is over and the hidden tests have run. */
  hiddenTests: PublicHiddenTests | null;
  aiWaitMs: Session["aiWaitMs"];
  serverNow: string;
}

/**
 * The only session shape that reaches the browser. It leaves out which hidden facts
 * qualified or were disclosed, and any naive code or values from unreliable mode.
 */
export async function publicSession(
  session: Session,
  /** When `session` was read. The browser orders snapshots by it, so pass it if reading was earlier. */
  readAt: Date = new Date()
): Promise<PublicSession> {
  const serverNow = readAt.toISOString();
  const scenario = await loadScenarioSnapshot(session.id);
  const clientLog = await readLog<ClientLogEntry>(session.id, "client");
  const assistantLog = await readLog<AssistantLogEntry>(session.id, "assistant");
  const coachLog = await readLog<CoachLogEntry>(session.id, "coach");
  const runsLog = await readLog<TestRunLogEntry>(session.id, "runs");
  const over = session.state === "finished" || session.state === "abandoned";
  const d = session.deliverables;
  return {
    id: session.id,
    scenario: toPublicScenario(session.scenarioId, scenario),
    mode: session.mode,
    timers: session.timers,
    ignoreAiWait: session.ignoreAiWait,
    state: session.state,
    part1: session.part1,
    checkpoints: checkpoints(session),
    clientUnread: session.clientUnread,
    part2: session.part2,
    part2AutoStartAt: session.part2AutoStartAt,
    pausedAt: session.pausedAt,
    access: access(session),
    deliverables: {
      plan: { text: d.plan.text, revision: d.plan.revision },
      note: { text: d.note.text, revision: d.note.revision },
      serverPy: { text: d.serverPy.text, revision: d.serverPy.revision },
    },
    client: clientLog.map((e) => ({
      role: e.role,
      text: e.text,
      at: e.at,
      late: e.late ?? false,
      unprompted: e.unprompted ?? false,
    })),
    assistant: assistantLog.map((e) => ({
      question: e.question,
      askedAt: e.askedAt,
      answeredAt: e.answeredAt,
      code: e.code,
      explanation: e.explanation,
      result: e.envelope?.status === "ok" ? e.envelope.result : null,
      printed: e.envelope?.printed ?? "",
      error: e.error,
      attempts: e.attempts,
      late: e.late,
    })),
    coach: coachLog.map((e) => ({
      role: e.role,
      text: e.text,
      at: e.at,
      late: e.late ?? false,
      step:
        e.role === "coach" && e.gate?.step != null
          ? { n: e.gate.step, explained: e.gate.understood }
          : null,
    })),
    runs: runsLog.map((r) => ({
      n: r.n,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      late: r.late,
      passed: r.passed,
      total: r.total,
    })),
    hiddenTests:
      over && session.hiddenTests
        ? {
            passed: session.hiddenTests.passed,
            total: session.hiddenTests.total,
            cases: session.hiddenTests.cases.map((c) => ({ pass: c.pass, reason: c.reason })),
            error: session.hiddenTests.error,
          }
        : null,
    aiWaitMs: session.aiWaitMs,
    serverNow,
  };
}
