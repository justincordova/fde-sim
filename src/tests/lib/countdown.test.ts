import { describe, expect, it } from "vitest";
import { countdownTone, formatClock, spokenDuration, thresholds } from "@/lib/ui/countdown";

const MIN = 60_000;

describe("countdown", () => {
  it("formats minutes and seconds, with hours only when needed, never below zero", () => {
    expect(formatClock(15 * MIN)).toBe("15:00");
    expect(formatClock(61_000)).toBe("1:01");
    expect(formatClock(500)).toBe("0:01");
    expect(formatClock(-5_000)).toBe("0:00");
    expect(formatClock(90 * MIN)).toBe("1:30:00");
  });

  it("scales the warning thresholds with the part's length, within bounds", () => {
    expect(thresholds(15 * MIN)).toEqual({ warn: 3 * MIN, danger: 45_000 });
    expect(thresholds(60 * MIN)).toEqual({ warn: 5 * MIN, danger: MIN });
    expect(thresholds(2 * MIN)).toEqual({ warn: MIN, danger: 30_000 });
  });

  it("turns amber, then red", () => {
    expect(countdownTone(4 * MIN, 15 * MIN)).toBe("calm");
    expect(countdownTone(3 * MIN, 15 * MIN)).toBe("warn");
    expect(countdownTone(40_000, 15 * MIN)).toBe("danger");
    expect(countdownTone(0, null)).toBe("danger");
  });

  it("speaks durations in words", () => {
    expect(spokenDuration(3 * MIN)).toBe("3 minutes");
    expect(spokenDuration(MIN)).toBe("1 minute");
    expect(spokenDuration(45_000)).toBe("45 seconds");
  });
});
