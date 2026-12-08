import { describe, expect, it } from "vitest";
import {
  access,
  advance,
  applySave,
  BETWEEN_PARTS_MS,
  checkDeliverableSave,
  createSession,
  isLate,
  type NewSessionInput,
  recordAiWait,
  SessionRuleError,
  setStep,
  transition,
} from "@/lib/sessions/engine";
import type { Session } from "@/lib/sessions/schema";

const T0 = Date.parse("2026-12-08T15:00:00.000Z");
const MIN = 60_000;
const role = { provider: "claude-cli" as const, model: "haiku" };
const base: NewSessionInput = {
  id: "s1",
  scenarioId: "dup",
  scenarioHash: "h",
  runnerVersion: "1",
  mode: "exam",
  timers: { enabled: true, part1Minutes: 15, part2Minutes: 30 },
  ignoreAiWait: false,
  unreliable: { enabled: false, probability: 0.3 },
  roles: { client: role, assistant: role, coach: role, grader: role, generator: role },
};

const exam = () => createSession(base, T0);
const practice = (timersOn = true) =>
  createSession({ ...base, mode: "practice", timers: { ...base.timers, enabled: timersOn } }, T0);
const toStep = (s: Session, step: number) => {
  let out = s;
  for (let i = out.step + 1; i <= step; i++) out = setStep(out, i, T0 + 1000);
  return out;
};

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

  it("practice mode waits for Start Part 2 instead of auto-starting", () => {
    const s = advance(practice(), T0 + 60 * MIN).session;
    expect(s.state).toBe("between");
    expect(s.part2AutoStartAt).toBeNull();
  });

  it("practice with timers off has no deadlines", () => {
    const s = practice(false);
    expect(s.part1.deadline).toBeNull();
    expect(advance(s, T0 + 1000 * MIN).session.state).toBe("part1");
  });

  it("exam mode always has timers, even if they were switched off", () => {
    const s = createSession({ ...base, timers: { ...base.timers, enabled: false } }, T0);
    expect(s.timers.enabled).toBe(true);
  });
});

describe("pausing", () => {
  it("isn't allowed in exam mode", () => {
    expect(() => transition(exam(), "pause", T0)).toThrow(SessionRuleError);
  });

  it("moves the deadline later by the paused time and records the pause", () => {
    const paused = transition(practice(), "pause", T0 + MIN);
    expect(access(paused).client).toBe("none");
    expect(advance(paused, T0 + 60 * MIN).session.state).toBe("part1");
    const resumed = transition(paused, "resume", T0 + 11 * MIN);
    expect(resumed.part1.deadline).toBe(new Date(T0 + 25 * MIN).toISOString());
    expect(resumed.pauses).toHaveLength(1);
  });

  it("rejects writes while paused", () => {
    const paused = transition(toStep(practice(), 4), "pause", T0 + MIN);
    expect(() => checkDeliverableSave(paused, "plan", T0 + 2 * MIN, T0 + 2 * MIN)).toThrow(
      /paused/
    );
  });
});

describe("steps and panel access", () => {
  it("accumulates panels step by step", () => {
    let s = exam();
    expect(access(s)).toMatchObject({ client: "none", assistant: "none", plan: "none" });
    s = toStep(s, 2);
    expect(access(s).client).toBe("use");
    s = toStep(s, 3);
    expect(access(s).assistant).toBe("use");
    s = toStep(s, 4);
    expect(access(s).plan).toBe("use");
    s = toStep(s, 5);
    expect(access(s)).toMatchObject({ plan: "read", note: "use" });
  });

  it("exam mode only moves forward one step at a time", () => {
    expect(() => setStep(exam(), 3, T0)).toThrow(/one step at a time/);
    expect(() => setStep(toStep(exam(), 3), 2, T0)).toThrow(SessionRuleError);
  });

  it("practice mode can revisit steps and keeps the plan editable at step 5", () => {
    const s = toStep(practice(), 5);
    expect(access(s).plan).toBe("use");
    const back = setStep(s, 2, T0 + 2000);
    expect(back.maxStep).toBe(5);
    expect(access(back)).toMatchObject({ assistant: "use", note: "use" });
  });

  it("freezes Part 1 when it ends and opens Part 2's tools", () => {
    const between = transition(toStep(exam(), 5), "finish-part1", T0 + 5 * MIN);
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
      summary: "use",
      plan: "read",
    });
  });
});

describe("deliverable saves around the deadline", () => {
  const atStep5 = () => toStep(exam(), 5);
  const deadline = T0 + 15 * MIN;

  it("accepts a save made before the deadline that arrives within the 3 s grace period", () => {
    const ended = advance(atStep5(), deadline + 2000).session;
    expect(() =>
      checkDeliverableSave(ended, "note", deadline + 2000, deadline - 500)
    ).not.toThrow();
  });

  it("rejects a save made after the deadline, or arriving after the grace period", () => {
    const ended = advance(atStep5(), deadline + 2000).session;
    expect(() => checkDeliverableSave(ended, "note", deadline + 2000, deadline + 1500)).toThrow(
      /Time is up/
    );
    const later = advance(atStep5(), deadline + 4000).session;
    expect(() => checkDeliverableSave(later, "note", deadline + 4000, deadline - 500)).toThrow(
      /Time is up/
    );
  });

  it("marks replies that arrive after the deadline as late", () => {
    const s = atStep5();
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
  it("only moves the deadline in practice with 'Don't count AI waits', beyond 3 s", () => {
    const on = createSession({ ...base, mode: "practice", ignoreAiWait: true }, T0);
    const moved = recordAiWait(on, "part1", 8000);
    expect(
      Date.parse(moved.part1.deadline as string) - Date.parse(on.part1.deadline as string)
    ).toBe(5000);
    expect(moved.aiWaitMs.part1).toBe(8000);
    const examWait = recordAiWait(exam(), "part1", 8000);
    expect(examWait.part1.deadline).toBe(exam().part1.deadline);
  });
});
