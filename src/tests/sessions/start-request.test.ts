import { describe, expect, it } from "vitest";
import { StartSessionRequestSchema } from "@/lib/sessions/schema";

const valid = {
  scenarioId: "duplicate-invoice-payments",
  unreliable: { enabled: true, probability: 0.3 },
};

describe("starting a session", () => {
  it("accepts a scenario and the unreliable-assistant setting", () => {
    expect(StartSessionRequestSchema.parse(valid)).toEqual(valid);
  });

  it("rejects a request that tries to choose the mode, timers or AI-wait handling", () => {
    for (const extra of [
      { mode: "practice" },
      { mode: "exam" },
      { timers: { enabled: false, part1Minutes: 60, part2Minutes: 60 } },
      { ignoreAiWait: true },
    ]) {
      expect(StartSessionRequestSchema.safeParse({ ...valid, ...extra }).success).toBe(false);
    }
  });

  it("rejects extra fields inside the unreliable setting", () => {
    const sneaky = { ...valid, unreliable: { ...valid.unreliable, timers: false } };
    expect(StartSessionRequestSchema.safeParse(sneaky).success).toBe(false);
  });
});
