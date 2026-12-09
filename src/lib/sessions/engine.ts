// Pure session rules: timers, deadlines, pauses, steps, panel access, and revision
// conflicts. No I/O, and `now` is always passed in, so every rule is unit-testable.

import type { RoleAssignment } from "@/lib/config/schema";
import {
  type Deliverable,
  type DeliverableName,
  MAIN_PY_TEMPLATE,
  SESSION_SCHEMA_VERSION,
  type Session,
} from "./schema";

export type Part = "part1" | "part2";

export const BETWEEN_PARTS_MS = 2 * 60_000;
export const DELIVERABLE_GRACE_MS = 3_000;
/** Allowed disagreement between the browser's adjusted timestamp and the server clock. */
export const CLOCK_TOLERANCE_MS = 1_000;
export const AI_WAIT_ALLOWANCE_MS = 3_000;
/** A pending AI call older than this is treated as lost (e.g. the server restarted mid-call). */
export const AI_PENDING_MAX_MS = 10 * 60_000;
const WRITER_HISTORY = 100;

export class SessionRuleError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SessionRuleError";
    this.code = code;
  }
}

const iso = (ms: number) => new Date(ms).toISOString();
const ms = (value: string) => Date.parse(value);

function emptyDeliverable(text = ""): Deliverable {
  return { text, revision: 0, writers: [], updatedAt: null };
}

export interface NewSessionInput {
  id: string;
  scenarioId: string;
  scenarioHash: string;
  runnerVersion: string;
  mode: "exam" | "practice";
  timers: { enabled: boolean; part1Minutes: number; part2Minutes: number };
  ignoreAiWait: boolean;
  unreliable: { enabled: boolean; probability: number };
  roles: Session["roles"];
}

export function createSession(input: NewSessionInput, now: number): Session {
  const timersOn = input.mode === "exam" || input.timers.enabled;
  return {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id: input.id,
    scenarioId: input.scenarioId,
    scenarioHash: input.scenarioHash,
    runnerVersion: input.runnerVersion,
    createdAt: iso(now),
    mode: input.mode,
    timers: { ...input.timers, enabled: timersOn },
    ignoreAiWait: input.mode === "practice" && timersOn && input.ignoreAiWait,
    unreliable: input.unreliable,
    roles: input.roles,
    modelsUsed: {},
    state: "part1",
    step: 1,
    maxStep: 1,
    part1: {
      startedAt: iso(now),
      deadline: timersOn ? iso(now + input.timers.part1Minutes * 60_000) : null,
      endedAt: null,
    },
    part2: { startedAt: null, deadline: null, endedAt: null },
    part2AutoStartAt: null,
    pausedAt: null,
    pauses: [],
    aiWaitMs: { part1: 0, part2: 0 },
    aiPending: [],
    deliverables: {
      plan: emptyDeliverable(),
      note: emptyDeliverable(),
      summary: emptyDeliverable(),
      mainPy: emptyDeliverable(MAIN_PY_TEMPLATE),
    },
    disclosedFactIds: [],
    runCount: 0,
    finishedAt: null,
  };
}

function endPart1(session: Session, at: number): Session {
  return {
    ...session,
    state: "between",
    part1: { ...session.part1, endedAt: iso(at) },
    part2AutoStartAt: session.mode === "exam" ? iso(at + BETWEEN_PARTS_MS) : null,
  };
}

function startPart2At(session: Session, at: number): Session {
  return {
    ...session,
    state: "part2",
    part2: {
      startedAt: iso(at),
      deadline: session.timers.enabled ? iso(at + session.timers.part2Minutes * 60_000) : null,
      endedAt: null,
    },
    part2AutoStartAt: null,
  };
}

function finishAt(
  session: Session,
  at: number,
  state: "finished" | "abandoned" = "finished"
): Session {
  const part2 =
    session.state === "part2" && session.part2.endedAt === null
      ? { ...session.part2, endedAt: iso(at) }
      : session.part2;
  const part1 =
    session.state === "part1" && session.part1.endedAt === null
      ? { ...session.part1, endedAt: iso(at) }
      : session.part1;
  return { ...session, state, part1, part2, pausedAt: null, finishedAt: iso(at) };
}

export interface AdvanceResult {
  session: Session;
  changed: boolean;
  /** True when the Part 2 deadline just passed, so running Part 2 containers must be killed. */
  part2Ended: boolean;
}

/**
 * Applies every deadline that has passed. Called on each load, so a session whose tab was
 * closed is finalized the next time the app touches it, at the original deadline times.
 */
export function advance(session: Session, now: number): AdvanceResult {
  let s = session;
  let part2Ended = false;
  if (s.pausedAt) return { session: s, changed: false, part2Ended };
  for (let guard = 0; guard < 4; guard++) {
    if ((s.state === "part1" || s.state === "part2") && aiCallPending(s, s.state, now)) {
      break;
    }
    if (s.state === "part1" && s.part1.deadline && now >= ms(s.part1.deadline)) {
      s = endPart1(s, ms(s.part1.deadline));
    } else if (s.state === "between" && s.part2AutoStartAt && now >= ms(s.part2AutoStartAt)) {
      s = startPart2At(s, ms(s.part2AutoStartAt));
    } else if (s.state === "part2" && s.part2.deadline && now >= ms(s.part2.deadline)) {
      s = finishAt(s, ms(s.part2.deadline));
      part2Ended = true;
    } else {
      break;
    }
  }
  return { session: s, changed: s !== session, part2Ended };
}

/** With "Don't count AI waits", a part's deadline waits for AI calls still in progress. */
function aiCallPending(session: Session, part: Part, now: number): boolean {
  return (
    session.ignoreAiWait &&
    session.aiPending.some((p) => p.part === part && now - ms(p.startedAt) < AI_PENDING_MAX_MS)
  );
}

export function beginAiCall(session: Session, part: Part, id: string, now: number): Session {
  if (!session.ignoreAiWait) return session;
  const fresh = session.aiPending.filter((p) => now - ms(p.startedAt) < AI_PENDING_MAX_MS);
  return { ...session, aiPending: [...fresh, { id, part, startedAt: iso(now) }] };
}

export function endAiCall(session: Session, id: string): Session {
  if (!session.aiPending.some((p) => p.id === id)) return session;
  return { ...session, aiPending: session.aiPending.filter((p) => p.id !== id) };
}

/** Ends a pause: records it and moves the current part's deadline later by its length. */
function resumeAt(s: Session, now: number): Session {
  if (!s.pausedAt) return s;
  const part: Part = s.state === "part2" ? "part2" : "part1";
  const pausedMs = now - ms(s.pausedAt);
  const current = s[part];
  return {
    ...s,
    pausedAt: null,
    pauses: [...s.pauses, { part, startedAt: s.pausedAt, endedAt: iso(now) }],
    [part]: {
      ...current,
      deadline: current.deadline ? iso(ms(current.deadline) + pausedMs) : null,
    },
  };
}

export type Transition = "finish-part1" | "start-part2" | "finish" | "pause" | "resume" | "abandon";

export function transition(session: Session, action: Transition, now: number): Session {
  const s = advance(session, now).session;
  const paused = s.pausedAt !== null;
  if (paused && action !== "resume" && action !== "abandon") {
    throw new SessionRuleError("paused", "The session is paused. Resume it first.");
  }
  switch (action) {
    case "finish-part1":
      if (s.state !== "part1") throw new SessionRuleError("state", "Part 1 has already ended.");
      return endPart1(s, now);
    case "start-part2":
      if (s.state !== "between")
        throw new SessionRuleError("state", "Part 2 can only start after Part 1.");
      return startPart2At(s, now);
    case "finish":
      if (s.state !== "part2") throw new SessionRuleError("state", "Only Part 2 can be finished.");
      return finishAt(s, now);
    case "abandon":
      if (s.state === "finished" || s.state === "abandoned") {
        throw new SessionRuleError("state", "The session is already over.");
      }
      // A pause still open is recorded, so it isn't counted as time worked.
      return finishAt(resumeAt(s, now), now, "abandoned");
    case "pause": {
      if (s.mode !== "practice" || !s.timers.enabled) {
        throw new SessionRuleError(
          "rules",
          "Pausing is only available in practice mode with timers on."
        );
      }
      if (s.state !== "part1" && s.state !== "part2")
        throw new SessionRuleError("state", "Nothing to pause.");
      return { ...s, pausedAt: iso(now) };
    }
    case "resume": {
      if (!s.pausedAt) throw new SessionRuleError("state", "The session isn't paused.");
      return resumeAt(s, now);
    }
  }
}

/** Exam: one step forward at a time. Practice: any step up to one past the furthest reached. */
export function setStep(session: Session, step: number, now: number): Session {
  const s = advance(session, now).session;
  if (s.state !== "part1" || s.pausedAt)
    throw new SessionRuleError("state", "Steps can only change during Part 1.");
  if (!Number.isInteger(step) || step < 1 || step > 5)
    throw new SessionRuleError("rules", "No such step.");
  if (s.mode === "exam" && step !== s.step + 1) {
    throw new SessionRuleError("rules", "In exam mode you move forward one step at a time.");
  }
  if (s.mode === "practice" && step > s.maxStep + 1) {
    throw new SessionRuleError("rules", "Finish the current step first.");
  }
  return { ...s, step, maxStep: Math.max(s.maxStep, step) };
}

export type PanelAccess = "none" | "use" | "read";

export interface Access {
  client: PanelAccess;
  assistant: PanelAccess;
  plan: PanelAccess;
  note: PanelAccess;
  editor: PanelAccess;
  coach: PanelAccess;
  summary: PanelAccess;
}

const NOTHING: Access = {
  client: "none",
  assistant: "none",
  plan: "none",
  note: "none",
  editor: "none",
  coach: "none",
  summary: "none",
};

/** What each panel allows right now. Practice mode keeps everything reached so far usable. */
export function access(session: Session): Access {
  if (session.pausedAt) return NOTHING;
  const reached = session.mode === "exam" ? session.step : session.maxStep;
  const part1Read = (minStep: number): PanelAccess => (reached >= minStep ? "read" : "none");
  switch (session.state) {
    case "part1":
      return {
        ...NOTHING,
        client: reached >= 2 ? "use" : "none",
        assistant: reached >= 3 ? "use" : "none",
        plan:
          reached >= 4 ? (session.mode === "exam" && session.step === 5 ? "read" : "use") : "none",
        note: reached >= 5 ? "use" : "none",
      };
    case "between":
      return {
        ...NOTHING,
        client: part1Read(2),
        assistant: part1Read(3),
        plan: part1Read(4),
        note: part1Read(5),
      };
    case "part2":
      return {
        client: part1Read(2),
        assistant: part1Read(3),
        plan: "read",
        note: "read",
        editor: "use",
        coach: "use",
        summary: "use",
      };
    default:
      return {
        client: "read",
        assistant: "read",
        plan: "read",
        note: "read",
        editor: "read",
        coach: "read",
        summary: "read",
      };
  }
}

const DELIVERABLE_PANEL: Record<DeliverableName, { part: Part; panel: keyof Access }> = {
  plan: { part: "part1", panel: "plan" },
  note: { part: "part1", panel: "note" },
  summary: { part: "part2", panel: "summary" },
  mainPy: { part: "part2", panel: "editor" },
};

/** Access as it was when a part ended, used for saves inside the grace period. */
function accessAtEndOf(session: Session, part: Part): Access {
  return access({ ...session, state: part, pausedAt: null });
}

/**
 * Whether a deliverable save is accepted. Saves made before a part ended are accepted for
 * DELIVERABLE_GRACE_MS afterwards; `createdAt` is the browser's timestamp in server time.
 */
export function checkDeliverableSave(
  session: Session,
  name: DeliverableName,
  now: number,
  createdAt: number
) {
  const { part, panel } = DELIVERABLE_PANEL[name];
  if (session.pausedAt) throw new SessionRuleError("paused", "The session is paused.");
  if (session.state === part) {
    if (access(session)[panel] !== "use")
      throw new SessionRuleError("locked", "This can't be edited right now.");
    return;
  }
  const endedAt = session[part].endedAt;
  const inGrace =
    endedAt !== null &&
    now <= ms(endedAt) + DELIVERABLE_GRACE_MS &&
    createdAt <= ms(endedAt) + CLOCK_TOLERANCE_MS &&
    accessAtEndOf(session, part)[panel] === "use";
  if (!inGrace)
    throw new SessionRuleError("time", "Time is up for this part. The last saved version is kept.");
}

/** Throws unless a part is running (not paused, not ended) and the panel can be used. */
export function requireActive(session: Session, part: Part, panel: keyof Access) {
  if (session.pausedAt) throw new SessionRuleError("paused", "The session is paused.");
  if (session.state !== part) {
    throw new SessionRuleError(
      "time",
      part === "part1" ? "Part 1 has ended." : "Part 2 isn't running."
    );
  }
  if (access(session)[panel] !== "use")
    throw new SessionRuleError("locked", "That isn't available at this step.");
}

/** A reply to a request sent while the part was running, arriving after it ended, is late. */
export function isLate(session: Session, part: Part, now: number): boolean {
  const deadline = session[part].deadline;
  return session.state !== part || (deadline !== null && now >= ms(deadline));
}

export interface SaveRequest {
  text: string;
  baseRevision: number;
  tabId: string;
}

/**
 * Applies a save with conflict detection: rejected when the deliverable moved past the save's
 * base revision and any of those newer revisions came from a different tab. A tab's own
 * overlapping saves never conflict.
 */
export function applySave(current: Deliverable, save: SaveRequest, now: number): Deliverable {
  if (save.baseRevision > current.revision) {
    throw new SessionRuleError(
      "conflict",
      "This session changed in another tab. Reload to continue."
    );
  }
  if (save.baseRevision < current.revision) {
    const newer = current.writers.filter((w) => w.revision > save.baseRevision);
    const unknown = current.revision - save.baseRevision > newer.length;
    if (unknown || newer.some((w) => w.tabId !== save.tabId)) {
      throw new SessionRuleError(
        "conflict",
        "This session changed in another tab. Reload to continue."
      );
    }
  }
  const revision = current.revision + 1;
  return {
    text: save.text,
    revision,
    writers: [...current.writers, { revision, tabId: save.tabId }].slice(-WRITER_HISTORY),
    updatedAt: iso(now),
  };
}

/** Records AI wait time, and in practice with "Don't count AI waits" moves the deadline later. */
export function recordAiWait(session: Session, part: Part, waitMs: number): Session {
  const s = {
    ...session,
    aiWaitMs: { ...session.aiWaitMs, [part]: session.aiWaitMs[part] + waitMs },
  };
  const deadline = s[part].deadline;
  // While paused, resuming already moves the deadline for that time, so don't count it twice.
  if (!s.ignoreAiWait || !deadline || s.state !== part || s.pausedAt) return s;
  const extra = Math.max(0, waitMs - AI_WAIT_ALLOWANCE_MS);
  return extra === 0 ? s : { ...s, [part]: { ...s[part], deadline: iso(ms(deadline) + extra) } };
}

export function recordModelUsed(session: Session, role: string, model: string): Session {
  const used = session.modelsUsed[role] ?? [];
  if (used.includes(model)) return session;
  return { ...session, modelsUsed: { ...session.modelsUsed, [role]: [...used, model] } };
}

export function roleAssignment(session: Session, role: keyof Session["roles"]): RoleAssignment {
  return session.roles[role];
}
