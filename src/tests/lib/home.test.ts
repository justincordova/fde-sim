import { describe, expect, it } from "vitest";
import { groupByTrack, pickNextScenario } from "@/lib/ui/home";

const scenario = (id: string, track: "practice" | "assessment" | null, playable = true) => ({
  id,
  track,
  status: { playable },
});

const list = [
  scenario("bank-rec", "assessment"),
  scenario("office-orders", "practice"),
  scenario("broken", null, false),
  scenario("client-contacts", "practice"),
];

describe("groupByTrack", () => {
  it("splits practice warm-ups from assessments, keeping the order", () => {
    const groups = groupByTrack(list);
    expect(groups.practice.map((s) => s.id)).toEqual(["office-orders", "client-contacts"]);
    expect(groups.assessment.map((s) => s.id)).toEqual(["bank-rec", "broken"]);
  });
});

describe("pickNextScenario", () => {
  it("starts someone who has never finished a session with a practice warm-up", () => {
    expect(pickNextScenario(list, {})?.id).toBe("office-orders");
  });

  it("skips warm-ups that can't be played yet", () => {
    const unplayable = [scenario("bank-rec", "assessment"), scenario("warm-up", "practice", false)];
    expect(pickNextScenario(unplayable, {})?.id).toBe("bank-rec");
  });

  it("picks the least-played scenario once something is finished", () => {
    const plays = { "office-orders": 2, "bank-rec": 1, "client-contacts": 1 };
    expect(pickNextScenario(list, plays)?.id).toBe("bank-rec");
    expect(pickNextScenario(list, { "office-orders": 1 })?.id).toBe("bank-rec");
  });

  it("returns null when nothing is playable", () => {
    expect(pickNextScenario([scenario("broken", null, false)], {})).toBeNull();
  });
});
