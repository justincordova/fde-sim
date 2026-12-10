import { describe, expect, it } from "vitest";
import {
  checkPlan,
  joinPlan,
  PLAN_HEADINGS,
  placeSection,
  splitPlan,
} from "@/lib/sessions/deliverable-checks";

const six = (fill: (i: number) => string) => PLAN_HEADINGS.map((_, i) => fill(i));

describe("plan sections", () => {
  it("round-trips exactly, keeping trailing newlines and spaces while typing", () => {
    const sections = six((i) =>
      i === 2 ? "Clean the data\n\n" : i === 4 ? "A list " : `part ${i}`
    );
    expect(splitPlan(joinPlan(sections))).toEqual(sections);
  });

  it("keeps an empty plan empty, and empty boxes empty", () => {
    expect(joinPlan(six(() => ""))).toBe("");
    expect(splitPlan("")).toEqual(six(() => ""));
    const one = six((i) => (i === 5 ? "Risk" : ""));
    expect(splitPlan(joinPlan(one))).toEqual(one);
  });

  it("counts a section only when something is written in it", () => {
    const text = joinPlan(six((i) => (i === 0 ? "Something" : "")));
    expect(checkPlan(text).headings.found).toEqual(["The problem"]);
    expect(checkPlan(text).headings.missing).toHaveLength(5);
  });

  it("moves text after a heading typed or pasted into a box to that heading's box", () => {
    const empty = six(() => "");
    const typed = placeSection(empty, 0, "Dupes.\n\nWhat I learned and assume:\nPaid twice");
    expect(typed.slice(0, 2)).toEqual(["Dupes.", "Paid twice"]);
    expect(splitPlan(joinPlan(typed))).toEqual(typed);

    const pasted = placeSection(empty, 0, joinPlan(six((i) => `part ${i + 1}`)));
    expect(pasted).toEqual(six((i) => `part ${i + 1}`));
    expect(splitPlan(joinPlan(pasted))).toEqual(pasted);
  });

  it("never drops a sentence that starts with a heading's words while it's typed", () => {
    const empty = six(() => "");
    for (const typed of [
      "The problem",
      "The problem ",
      "The problem is churn",
      "1. The parts\nfoo",
    ])
      expect(placeSection(empty, 0, typed)[0]).toBe(typed);
    expect(placeSection(empty, 2, "The parts")[2]).toBe("The parts");
  });

  it("keeps the text after a hyphen separator", () => {
    const placed = placeSection(
      six(() => ""),
      0,
      "Intro\nRisks and trade-offs - none yet"
    );
    expect(placed[0]).toBe("Intro");
    expect(placed[5]).toBe("none yet");
    expect(splitPlan("The problem - churn")[0]).toBe("churn");
  });

  it("keeps a box's text as typed when it has no heading in it", () => {
    expect(
      placeSection(
        six(() => ""),
        2,
        "Step one\n"
      )[2]
    ).toBe("Step one\n");
  });

  it("counts only the words written under the headings", () => {
    const text = joinPlan(
      six((i) => (i === 0 ? "Alex needs a total" : i === 3 ? "Rows and items" : ""))
    );
    expect(checkPlan(text).words).toBe(7);
  });

  it("reads an older free-form plan into the matching boxes", () => {
    const old =
      "Intro line\n## The problem\nDupes\nWhat I learned and assume: VOID doesn't count\nRisks and trade-offs\n- dates";
    const sections = splitPlan(old);
    expect(sections[0]).toBe("Intro line\nDupes");
    expect(sections[1]).toBe("VOID doesn't count");
    expect(sections[5]).toBe("- dates");
    expect(sections[2]).toBe("");
  });
});
