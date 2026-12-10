import { describe, expect, it } from "vitest";
import { draftScenarioJson, slugify } from "@/lib/scenarios/generator";

describe("slugify", () => {
  it("turns a model-supplied id into a safe scenario id", () => {
    expect(slugify("Expense Report Policy Breaches!")).toBe("expense-report-policy-breaches");
    expect(slugify("  --payroll__overtime--  ")).toBe("payroll-overtime");
    expect(slugify("../../etc/passwd")).toBe("etc-passwd");
  });

  it("caps the length without leaving a trailing hyphen", () => {
    const id = slugify(`${"a".repeat(49)} b`);
    expect(id.length).toBeLessThanOrEqual(50);
    expect(id.endsWith("-")).toBe(false);
  });

  it("falls back when nothing usable is left", () => {
    expect(slugify("!!!")).toBe("generated-scenario");
    expect(slugify("")).toBe("generated-scenario");
  });
});

describe("draftScenarioJson", () => {
  it("pretty-prints the model's scenario.json and always marks it an assessment", () => {
    const out = draftScenarioJson('{"title":"T","track":"practice"}');
    expect(JSON.parse(out)).toEqual({ title: "T", track: "assessment" });
    expect(out.endsWith("}\n")).toBe(true);
  });

  it("writes unparseable text as-is so validation can report it", () => {
    expect(draftScenarioJson("{not json")).toBe("{not json\n");
  });
});
