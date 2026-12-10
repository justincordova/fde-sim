import { describe, expect, it } from "vitest";
import { checkPlan, joinPlan, PLAN_HEADINGS, splitPlan } from "@/lib/sessions/deliverable-checks";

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

  it("stores every heading, so the heading check passes", () => {
    const text = joinPlan(six((i) => (i === 0 ? "Something" : "")));
    expect(checkPlan(text).headings.missing).toEqual([]);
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
