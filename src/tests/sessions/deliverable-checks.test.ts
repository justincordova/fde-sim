import { describe, expect, it } from "vitest";
import {
  checkNote,
  checkPlan,
  countWords,
  describeDeliverableChecks,
  joinPlan,
  PLAN_HEADINGS,
} from "@/lib/sessions/deliverable-checks";

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

describe("plan checks", () => {
  it("finds all six headings in the format the plan boxes save", () => {
    const c = checkPlan(joinPlan(PLAN_HEADINGS.map(() => "x")));
    expect(PLAN_HEADINGS).toHaveLength(6);
    expect(c.headings).toEqual({ found: [...PLAN_HEADINGS], missing: [], total: 6 });
  });

  it("accepts Markdown, numbering, case, '&' and text after a colon", () => {
    const plan = [
      "## The Problem",
      "Paid twice.",
      "**What I learned and assume:** they pay twice",
      "1. The parts",
      "Group, then compare.",
      "- The things & how they link — payments to vendors",
      "THE FIRST VERSION IN A WEEK",
      "A script.",
      "Risks and tradeoffs:",
      "Missed matches.",
    ].join("\n");
    expect(checkPlan(plan).headings.missing).toEqual([]);
  });

  it("names the missing headings and ignores sentences that only start like one", () => {
    const plan = "The problem:\nThe problem is that we pay twice.\nThe parts list is long.";
    const c = checkPlan(plan);
    expect(c.headings.found).toEqual(["The problem"]);
    expect(c.headings.missing).toContain("The parts");
    expect(c.headings.missing).toHaveLength(5);
  });

  it("checks the 200–300 word target", () => {
    expect(checkPlan(words(199)).wordsInRange).toBe(false);
    expect(checkPlan(words(200))).toMatchObject({ words: 200, wordsInRange: true });
    expect(checkPlan(words(300)).wordsInRange).toBe(true);
    expect(checkPlan(words(301)).wordsInRange).toBe(false);
  });
});

describe("note checks", () => {
  it("counts words against the 60-word limit", () => {
    expect(checkNote(words(60))).toEqual({ words: 60, max: 60, withinLimit: true });
    expect(checkNote(words(61)).withinLimit).toBe(false);
    expect(checkNote("   ")).toMatchObject({ words: 0, withinLimit: true });
  });

  it("counts words split by any whitespace", () => {
    expect(countWords("  Hi Dana,\n\nwe found  12 duplicates. ")).toBe(6);
  });
});

describe("grader summary", () => {
  it("states headings, plan length and note length", () => {
    const text = describeDeliverableChecks("The problem:\nx", words(70));
    expect(text).toContain("Plan sections filled in: 1 of 6 (empty: What I learned and assume;");
    expect(text).toContain("Plan length: 1 words (target 200–300, outside the target)");
    expect(text).toContain("Note length: 70 words (limit 60, over the limit)");
  });
});
