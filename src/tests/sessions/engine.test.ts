import { describe, expect, it } from "vitest";
import {
  AI_PENDING_MAX_MS,
  access,
  advance,
  applySave,
  BETWEEN_PARTS_MS,
  beginAiCall,
  checkDeliverableSave,
  checkpoints,
  createSession,
  endAiCall,
  isLate,
  lateMessageDue,
  lateMessageDueAt,
  markClientRead,
  markLateMessageDelivered,
  type NewSessionInput,
  recordAiWait,
  SessionRuleError,
  transition,
} from "@/lib/sessions/engine";
import { migrateSession, type Session, SessionSchema } from "@/lib/sessions/schema";

const T0 = Date.parse("2026-12-08T15:00:00.000Z");
const MIN = 60_000;
const role = { provider: "claude-cli" as const, model: "haiku" };
const base: NewSessionInput = {
  id: "s1",
  scenarioId: "dup",
  scenarioHash: "h",
  runnerVersion: "1",
  timers: { part1Minutes: 15, part2Minutes: 30 },
  unreliable: { enabled: false, probability: 0.3 },
  roles: { client: role, assistant: role, coach: role, grader: role, generator: role },
  serverPy: "def tool(rows: list[dict]) -> dict:\n    return {}\n",
};

const exam = () => createSession(base, T0);
/** An older practice-mode session as saved on disk. New sessions can't be created this way. */
const legacyPractice = ({ timersOn = true, ignoreAiWait = false } = {}): Session => {
  const s = createSession(base, T0);
  return {
    ...s,
    mode: "practice",
    ignoreAiWait,
    timers: { ...s.timers, enabled: timersOn },
    part1: { ...s.part1, deadline: timersOn ? s.part1.deadline : null },
  };
};
/** Older practice sessions could be saved paused; new ones can't pause. */
const pausedAt = (s: Session, at: number): Session => ({
  ...s,
  pausedAt: new Date(at).toISOString(),
});

describe("deadlines and finalization", () => {
  it("ends Part 1 at its deadline, then auto-starts Part 2 two minutes later in exam mode", () => {
    const s = exam();
    expect(s.part1.deadline).toBe(new Date(T0 + 15 * MIN).toISOString());
    const afterPart1 = advance(s, T0 + 15 * MIN).session;
    expect(afterPart1.state).toBe("between");
    expect(afterPart1.part1.endedAt).toBe(new Date(T0 + 15 * MIN).toISOString());
    const afterGap = advance(afterPart1, T0 + 15 * MIN + BETWEEN_PARTS_MS).session;
    expect(afterGap.state).toBe("part2");
    expect(afterGap.part2.deadline).toBe(new Date(T0 + 47 * MIN).toISOString());
  });

  it("finalizes a session whose tab was closed, at the original deadline times", () => {
    const result = advance(exam(), T0 + 5 * 60 * MIN);
    expect(result.session.state).toBe("finished");
    expect(result.session.finishedAt).toBe(new Date(T0 + 47 * MIN).toISOString());
    expect(result.part2Ended).toBe(true);
  });

  it("still lets an older practice session wait for Start Part 2", () => {
    const s = advance(legacyPractice(), T0 + 60 * MIN).session;
    expect(s.state).toBe("between");
    expect(s.part2AutoStartAt).toBeNull();
  });

  it("still runs an older untimed practice session without deadlines", () => {
    const s = legacyPractice({ timersOn: false });
    expect(advance(s, T0 + 1000 * MIN).session.state).toBe("part1");
  });

  it("runs every new session under exam rules, on the timers it's given", () => {
    const s = createSession({ ...base, timers: { part1Minutes: 10, part2Minutes: 20 } }, T0);
    expect(s).toMatchObject({
      mode: "exam",
      timers: { enabled: true, part1Minutes: 10, part2Minutes: 20 },
      ignoreAiWait: false,
      pausedAt: null,
    });
    expect(s.part1.deadline).toBe(new Date(T0 + 10 * MIN).toISOString());
  });
});

describe("repeated actions", () => {
  it("treats a repeated hand-in or start as already done", () => {
    const between = transition(exam(), "finish-part1", T0 + MIN);
    expect(transition(between, "finish-part1", T0 + MIN + 500)).toEqual(between);
    const part2 = transition(between, "start-part2", T0 + 2 * MIN);
    expect(transition(part2, "start-part2", T0 + 2 * MIN + 500)).toEqual(part2);
    const done = transition(part2, "finish", T0 + 3 * MIN);
    expect(transition(done, "finish", T0 + 3 * MIN + 500)).toEqual(done);
    expect(transition(done, "abandon", T0 + 4 * MIN)).toEqual(done);
  });

  it("still refuses an action that skips a part", () => {
    expect(() => transition(exam(), "finish", T0 + MIN)).toThrow(SessionRuleError);
  });

  it("says Part 2 hasn't started when server.py is saved during Part 1", () => {
    expect(() => checkDeliverableSave(exam(), "serverPy", T0 + MIN, T0 + MIN)).toThrow(
      "hasn't started"
    );
  });
});

describe("older paused sessions", () => {
  it("can't be used until resumed", () => {
    expect(() =>
      transition(pausedAt(legacyPractice(), T0 + MIN), "finish-part1", T0 + 2 * MIN)
    ).toThrow(SessionRuleError);
  });

  it("moves the deadline later by the paused time and records the pause", () => {
    const paused = pausedAt(legacyPractice(), T0 + MIN);
    expect(access(paused).client).toBe("none");
    expect(advance(paused, T0 + 60 * MIN).session.state).toBe("part1");
    const resumed = transition(paused, "resume", T0 + 11 * MIN);
    expect(resumed.part1.deadline).toBe(new Date(T0 + 25 * MIN).toISOString());
    expect(resumed.pauses).toHaveLength(1);
  });

  it("rejects writes while paused", () => {
    const paused = pausedAt(legacyPractice(), T0 + MIN);
    expect(() => checkDeliverableSave(paused, "plan", T0 + 2 * MIN, T0 + 2 * MIN)).toThrow(
      /paused/
    );
  });
});

describe("panel access", () => {
  it("opens every Part 1 tool from the first minute, in old practice sessions too", () => {
    for (const s of [exam(), legacyPractice()]) {
      expect(access(s)).toMatchObject({
        client: "use",
        assistant: "use",
        plan: "use",
        note: "use",
        editor: "none",
      });
    }
  });

  it("reads sessions saved with the old step fields", () => {
    const old = { ...exam(), step: 3, maxStep: 4 } as Record<string, unknown>;
    delete old.lateMessageDeliveredAt;
    delete old.clientUnread;
    const parsed = SessionSchema.parse(old);
    expect(parsed).not.toHaveProperty("step");
    expect(parsed).toMatchObject({ lateMessageDeliveredAt: null, clientUnread: false });
  });

  it("freezes Part 1 when it ends and opens Part 2's tools", () => {
    const between = transition(exam(), "finish-part1", T0 + 5 * MIN);
    expect(access(between)).toMatchObject({
      client: "read",
      assistant: "read",
      plan: "read",
      note: "read",
      editor: "none",
    });
    const part2 = transition(between, "start-part2", T0 + 6 * MIN);
    expect(access(part2)).toMatchObject({
      editor: "use",
      coach: "use",
      plan: "read",
    });
  });
});

describe("deliverable saves around the deadline", () => {
  const deadline = T0 + 15 * MIN;

  it("accepts a save made before the deadline that arrives within the 3 s grace period", () => {
    const ended = advance(exam(), deadline + 2000).session;
    expect(() =>
      checkDeliverableSave(ended, "note", deadline + 2000, deadline - 500)
    ).not.toThrow();
  });

  it("rejects a save made after the deadline, or arriving after the grace period", () => {
    const ended = advance(exam(), deadline + 2000).session;
    expect(() => checkDeliverableSave(ended, "note", deadline + 2000, deadline + 1500)).toThrow(
      /Time is up/
    );
    const later = advance(exam(), deadline + 4000).session;
    expect(() => checkDeliverableSave(later, "note", deadline + 4000, deadline - 500)).toThrow(
      /Time is up/
    );
  });

  it("marks replies that arrive after the deadline as late", () => {
    const s = exam();
    expect(isLate(s, "part1", deadline - 1)).toBe(false);
    expect(isLate(s, "part1", deadline + 1)).toBe(true);
  });
});

describe("revision conflicts", () => {
  const empty = { text: "", revision: 0, writers: [], updatedAt: null };

  it("never conflicts with a tab's own overlapping saves", () => {
    const first = applySave(empty, { text: "a", baseRevision: 0, tabId: "A" }, T0);
    const second = applySave(first, { text: "ab", baseRevision: 0, tabId: "A" }, T0);
    expect(second.revision).toBe(2);
  });

  it("rejects a save when another tab wrote after its base revision", () => {
    const fromB = applySave(empty, { text: "b", baseRevision: 0, tabId: "B" }, T0);
    expect(() => applySave(fromB, { text: "a", baseRevision: 0, tabId: "A" }, T0)).toThrow(
      /another tab/
    );
    expect(applySave(fromB, { text: "a", baseRevision: 1, tabId: "A" }, T0).revision).toBe(2);
  });
});

describe("AI wait", () => {
  it("only moves the deadline in old practice sessions with 'Don't count AI waits', beyond 3 s", () => {
    const on = legacyPractice({ ignoreAiWait: true });
    const moved = recordAiWait(on, "part1", 8000);
    expect(
      Date.parse(moved.part1.deadline as string) - Date.parse(on.part1.deadline as string)
    ).toBe(5000);
    expect(moved.aiWaitMs.part1).toBe(8000);
    const examWait = recordAiWait(exam(), "part1", 8000);
    expect(examWait.part1.deadline).toBe(exam().part1.deadline);
  });
});

describe("review fixes", () => {
  it("records an open pause when a paused session is abandoned", () => {
    const paused = pausedAt(legacyPractice(), T0 + 5 * MIN);
    const abandoned = transition(paused, "abandon", T0 + 9 * MIN);
    expect(abandoned.state).toBe("abandoned");
    expect(abandoned.pauses).toEqual([
      {
        part: "part1",
        startedAt: new Date(T0 + 5 * MIN).toISOString(),
        endedAt: new Date(T0 + 9 * MIN).toISOString(),
      },
    ]);
  });

  it("doesn't move the deadline for AI wait while paused (resume already does)", () => {
    const on = legacyPractice({ ignoreAiWait: true });
    const paused = pausedAt(on, T0 + MIN);
    expect(recordAiWait(paused, "part1", 30_000).part1.deadline).toBe(on.part1.deadline);
    expect(recordAiWait(on, "part1", 30_000).part1.deadline).toBe(
      new Date(T0 + 15 * MIN + 27_000).toISOString()
    );
  });

  it("holds a deadline for a pending AI call with Don't count AI waits, so the reply can still count", () => {
    const on = legacyPractice({ ignoreAiWait: true });
    const deadline = T0 + 15 * MIN;
    const asking = beginAiCall(on, "part1", "c1", deadline - 10_000);
    // The deadline passes while waiting: the part stays open.
    expect(advance(asking, deadline + 20_000).session.state).toBe("part1");
    // The reply lands after 30 s: the wait moves the deadline, and the reply isn't late.
    const replied = recordAiWait(endAiCall(asking, "c1"), "part1", 30_000);
    expect(isLate(replied, "part1", deadline + 20_000)).toBe(false);
    expect(advance(replied, deadline + 20_000).session.state).toBe("part1");
    expect(advance(replied, deadline + 28_000).session.state).toBe("between");
  });

  it("ignores pending calls without the setting, and stale ones", () => {
    const off = beginAiCall(legacyPractice(), "part1", "c1", T0);
    expect(off.aiPending).toEqual([]);
    const on = legacyPractice({ ignoreAiWait: true });
    // Started long enough before the deadline that it's stale by the time the deadline passes.
    const stale = beginAiCall(on, "part1", "c1", T0 + 15 * MIN - AI_PENDING_MAX_MS - 1);
    expect(advance(stale, T0 + 15 * MIN).session.state).toBe("between");
  });
});

describe("checkpoints", () => {
  const at = (offset: number) => new Date(T0 + offset).toISOString();

  it("puts the plan at minute 10 and the note at minute 13 of a 15-minute Part 1", () => {
    expect(checkpoints(exam())).toEqual({ plan: at(10 * MIN), note: at(13 * MIN) });
  });

  it("scales them to the Part 1 length", () => {
    const s = createSession({ ...base, timers: { ...base.timers, part1Minutes: 30 } }, T0);
    expect(checkpoints(s)).toEqual({ plan: at(20 * MIN), note: at(26 * MIN) });
  });

  it("moves them later by a pause", () => {
    const paused = pausedAt(legacyPractice(), T0 + MIN);
    const resumed = transition(paused, "resume", T0 + 6 * MIN);
    expect(checkpoints(resumed)).toEqual({ plan: at(15 * MIN), note: at(18 * MIN) });
  });

  it("has none with timers off", () => {
    expect(checkpoints(legacyPractice({ timersOn: false }))).toEqual({ plan: null, note: null });
  });
});

describe("late client message", () => {
  it("is due at its minute, scaled to the Part 1 length", () => {
    expect(lateMessageDueAt(exam(), 8, 15)).toBe(T0 + 8 * MIN);
    const long = createSession({ ...base, timers: { ...base.timers, part1Minutes: 30 } }, T0);
    expect(lateMessageDueAt(long, 8, 15)).toBe(T0 + 16 * MIN);
    expect(lateMessageDueAt(legacyPractice({ timersOn: false }), 8, 15)).toBe(T0 + 8 * MIN);
    expect(lateMessageDueAt(exam(), 15, 15)).toBeNull();
  });

  it("is delivered once, after its minute and during Part 1 only", () => {
    const s = exam();
    expect(lateMessageDue(s, 8, 15, T0 + 7 * MIN)).toBe(false);
    expect(lateMessageDue(s, 8, 15, T0 + 8 * MIN)).toBe(true);
    const delivered = markLateMessageDelivered(s, T0 + 8 * MIN);
    expect(delivered).toMatchObject({
      lateMessageDeliveredAt: new Date(T0 + 8 * MIN).toISOString(),
      clientUnread: true,
    });
    expect(lateMessageDue(delivered, 8, 15, T0 + 9 * MIN)).toBe(false);
    const ended = transition(s, "finish-part1", T0 + 5 * MIN);
    expect(lateMessageDue(ended, 8, 15, T0 + 9 * MIN)).toBe(false);
  });

  it("doesn't count paused time and waits while paused", () => {
    const paused = pausedAt(legacyPractice(), T0 + 2 * MIN);
    expect(lateMessageDue(paused, 8, 15, T0 + 9 * MIN)).toBe(false);
    const resumed = transition(paused, "resume", T0 + 12 * MIN);
    expect(lateMessageDue(resumed, 8, 15, T0 + 17 * MIN)).toBe(false);
    expect(lateMessageDue(resumed, 8, 15, T0 + 18 * MIN)).toBe(true);
  });

  it("clears the unread flag once seen", () => {
    const delivered = markLateMessageDelivered(exam(), T0 + 8 * MIN);
    expect(markClientRead(delivered).clientUnread).toBe(false);
    const read = markClientRead(delivered);
    expect(markClientRead(read)).toBe(read);
  });
});

describe("createSession", () => {
  it("starts server.py from the scenario's skeleton, with no hidden test results", () => {
    const s = exam();
    expect(s.deliverables.serverPy.text).toBe(base.serverPy);
    expect(s.hiddenTests).toBeNull();
    expect(Object.keys(s.deliverables)).toEqual(["plan", "note", "serverPy"]);
  });
});

describe("migrateSession", () => {
  it("turns a version 1 session's main.py into serverPy and drops the summary", () => {
    const current = exam();
    const { serverPy, ...rest } = current.deliverables;
    const v1 = {
      ...current,
      schemaVersion: 1,
      deliverables: { ...rest, summary: serverPy, mainPy: { ...serverPy, text: "import pandas" } },
    };
    const migrated = SessionSchema.parse(migrateSession(JSON.parse(JSON.stringify(v1))));
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.deliverables.serverPy.text).toBe("import pandas");
    expect("summary" in migrated.deliverables).toBe(false);
  });
});
