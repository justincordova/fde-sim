import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AnswerKeySchema, ScenarioSchema } from "@/lib/scenarios/schema";
import { toPublicScenario } from "@/lib/scenarios/store";

const root = path.resolve(__dirname, "../../../scenarios");
const ids = readdirSync(root, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name);

describe.each(ids)("seed scenario %s", (id) => {
  const scenario = ScenarioSchema.parse(
    JSON.parse(readFileSync(path.join(root, id, "scenario.json"), "utf8"))
  );
  const key = AnswerKeySchema.parse(
    JSON.parse(readFileSync(path.join(root, id, "answer_key.json"), "utf8"))
  );

  it("has hidden facts that affect real answer-key facts", () => {
    const names = new Set(key.facts.map((f) => f.name));
    for (const fact of scenario.hiddenFacts)
      for (const a of fact.affects) expect(names).toContain(a);
  });

  it("has an answer-key test for every tool case, computed by solution_tool.py", () => {
    expect(key.tests.map((t) => [t.name, t.sample])).toEqual(
      scenario.tool.cases.map((c) => [c.name, c.sample === true])
    );
    expect(scenario.tool.todos.length).toBeGreaterThanOrEqual(3);
    expect(scenario.tool.todos.length).toBeLessThanOrEqual(5);
  });

  it("keeps the tool's cases out of the public view", () => {
    const publicJson = JSON.stringify(toPublicScenario(id, scenario));
    for (const c of scenario.tool.cases) expect(publicJson).not.toContain(c.name);
  });

  it("defaults to the real assessment's 15 + 30 minute timers", () => {
    expect(scenario.timers).toEqual({ part1Minutes: 15, part2Minutes: 30 });
  });

  it("keeps hidden facts, the don't-know list and rubric weights out of the public view", () => {
    const publicJson = JSON.stringify(toPublicScenario(id, scenario));
    for (const fact of scenario.hiddenFacts) {
      expect(publicJson).not.toContain(fact.content);
      expect(publicJson).not.toContain(fact.revealCondition);
    }
    for (const line of scenario.dontKnow) expect(publicJson).not.toContain(line);
    expect(publicJson).not.toContain("rubricWeights");
    expect(publicJson).not.toContain(scenario.persona.style);
  });
});
