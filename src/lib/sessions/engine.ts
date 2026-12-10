// Pure session rules: timers, deadlines, pauses, checkpoints, the late client message, panel
// access, and revision conflicts. No I/O, and `now` is always passed in, so every rule is unit-testable.

import type { RoleAssignment } from "@/lib/config/schema";
import {
  type Deliverable,
  type DeliverableName,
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
  /** The scenario's own timers: every new session runs under exam rules. */
  timers: { part1Minutes: number; part2Minutes: number };
  unreliable: { enabled: boolean; probability: number };
  roles: Session["roles"];
  /** The server.py skeleton generated from the scenario's tool. */
  serverPy: string;
}

/**
 * A new session always runs under exam rules: timers on, no pausing, AI waits count, and Part 2
 * starts by itself after the gap. Older practice sessions on disk keep their own settings.
 */
export function createSession(input: NewSessionInput, now: number): Session {
  return {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id: input.id,
    scenarioId: input.scenarioId,
    scenarioHash: input.scenarioHash,
    runnerVersion: input.runnerVersion,
    createdAt: iso(now),
    mode: "exam",
    timers: { enabled: true, ...input.timers },
    ignoreAiWait: false,
    unreliable: input.unreliable,
    roles: input.roles,
    modelsUsed: {},
    state: "part1",
    part1: {
      startedAt: iso(now),
      deadline: iso(now + input.timers.part1Minutes * 60_000),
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
      serverPy: emptyDeliverable(input.serverPy),
    },
    disclosedFactIds: [],
    lateMessageDeliveredAt: null,
    clientUnread: false,
    runCount: 0,
    hiddenTests: null,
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

/**
 * Ends a pause: records it and moves the current part's deadline later by its length. New
 * sessions can't pause; this only resumes or abandons an older practice session saved paused.
 */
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

export type Transition = "finish-part1" | "start-part2" | "finish" | "resume" | "abandon";

export function transition(session: Session, action: Transition, now: number): Session {
  const s = advance(session, now).session;
  const paused = s.pausedAt !== null;
  if (paused && action !== "resume" && action !== "abandon") {
    throw new SessionRuleError("paused", "The session is paused. Resume it first.");
  }
  // A repeated action (a double click, or Start Part 2 after the auto-start) is already done,
  // so it returns the session as it is instead of failing.
  const over = s.state === "finished" || s.state === "abandoned";
  switch (action) {
    case "finish-part1":
      if (s.state !== "part1") return s;
      return endPart1(s, now);
    case "start-part2":
      if (s.state === "part2" || over) return s;
      if (s.state !== "between")
        throw new SessionRuleError("state", "Part 2 can only start after Part 1.");
      return startPart2At(s, now);
    case "finish":
      if (over) return s;
      if (s.state !== "part2") throw new SessionRuleError("state", "Only Part 2 can be finished.");
      return finishAt(s, now);
    case "abandon":
      if (over) return s;
      // A pause still open is recorded, so it isn't counted as time worked.
      return finishAt(resumeAt(s, now), now, "abandoned");
    case "resume": {
      if (!s.pausedAt) throw new SessionRuleError("state", "The session isn't paused.");
      return resumeAt(s, now);
    }
  }
}

export type PanelAccess = "none" | "use" | "read";

export interface Access {
  client: PanelAccess;
  assistant: PanelAccess;
  plan: PanelAccess;
  note: PanelAccess;
  editor: PanelAccess;
  coach: PanelAccess;
}

const NOTHING: Access = {
  client: "none",
  assistant: "none",
  plan: "none",
  note: "none",
  editor: "none",
  coach: "none",
};

/** What each panel allows right now. Every Part 1 tool is open from the first minute. */
export function access(session: Session): Access {
  if (session.pausedAt) return NOTHING;
  switch (session.state) {
    case "part1":
      return { ...NOTHING, client: "use", assistant: "use", plan: "use", note: "use" };
    case "between":
      return { ...NOTHING, client: "read", assistant: "read", plan: "read", note: "read" };
    case "part2":
      return {
        client: "read",
        assistant: "read",
        plan: "read",
        note: "read",
        editor: "use",
        coach: "use",
      };
    default:
      return {
        client: "read",
        assistant: "read",
        plan: "read",
        note: "read",
        editor: "read",
        coach: "read",
      };
  }
}

const DELIVERABLE_PANEL: Record<DeliverableName, { part: Part; panel: keyof Access }> = {
  plan: { part: "part1", panel: "plan" },
  note: { part: "part1", panel: "note" },
  serverPy: { part: "part2", panel: "editor" },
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
  if (session[part].startedAt === null)
    throw new SessionRuleError(
      "locked",
      part === "part2" ? "Part 2 hasn't started yet." : "Part 1 hasn't started yet."
    );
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
    throw new SessionRuleError("locked", "That isn't available right now.");
}

/** A reply to a request sent while the part was running, arriving after it ended, is late. */
export function isLate(session: Session, part: Part, now: number): boolean {
  const deadline = session[part].deadline;
  return session.state !== part || (deadline !== null && now >= ms(deadline));
}

// ─── Checkpoints and the late client message ─────────────────────────────────

/** Where the checkpoints fall in a Part 1 of CHECKPOINT_BASE_MINUTES, scaled to its real length. */
export const CHECKPOINT_MINUTES = { plan: 10, note: 13 } as const;
export const CHECKPOINT_BASE_MINUTES = 15;
export type Checkpoint = keyof typeof CHECKPOINT_MINUTES;

/**
 * The server time at which a fraction of Part 1 has passed. It's measured back from the
 * deadline, so a pause or an AI-wait extension, which move the deadline, move it too.
 */
function part1PointAt(session: Session, fraction: number): number | null {
  const deadline = session.part1.deadline;
  if (!deadline) return null;
  return ms(deadline) - Math.round((1 - fraction) * session.timers.part1Minutes * 60_000);
}

/** When each checkpoint falls, as ISO times. Null without a Part 1 deadline (timers off). */
export function checkpoints(session: Session): Record<Checkpoint, string | null> {
  const at = (minute: number) => {
    const point = part1PointAt(session, minute / CHECKPOINT_BASE_MINUTES);
    return point === null ? null : iso(point);
  };
  return { plan: at(CHECKPOINT_MINUTES.plan), note: at(CHECKPOINT_MINUTES.note) };
}

/**
 * When the scenario's late client message is due. `atMinute` is on the scenario's own Part 1
 * clock and scales to the session's length like the checkpoints. With timers off it counts
 * from the start of Part 1. Null when it falls at or after the end of Part 1.
 */
export function lateMessageDueAt(
  session: Session,
  atMinute: number,
  scenarioPart1Minutes: number
): number | null {
  if (session.part1.deadline) {
    const fraction = atMinute / scenarioPart1Minutes;
    return fraction < 1 ? part1PointAt(session, fraction) : null;
  }
  return session.part1.startedAt ? ms(session.part1.startedAt) + atMinute * 60_000 : null;
}

/** Whether the late message should be delivered now: once, during Part 1, never while paused. */
export function lateMessageDue(
  session: Session,
  atMinute: number,
  scenarioPart1Minutes: number,
  now: number
): boolean {
  if (session.state !== "part1" || session.pausedAt || session.lateMessageDeliveredAt) return false;
  const deadline = session.part1.deadline;
  if (deadline && now >= ms(deadline)) return false;
  const dueAt = lateMessageDueAt(session, atMinute, scenarioPart1Minutes);
  return dueAt !== null && now >= dueAt;
}

export function markLateMessageDelivered(session: Session, now: number): Session {
  return { ...session, lateMessageDeliveredAt: iso(now), clientUnread: true };
}

export function markClientRead(session: Session): Session {
  return session.clientUnread ? { ...session, clientUnread: false } : session;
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

/**
 * Records AI wait time. Older practice sessions saved with "Don't count AI waits" also move the
 * deadline later; new sessions never set it.
 */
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
