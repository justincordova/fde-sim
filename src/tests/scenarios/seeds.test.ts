import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AnswerKeySchema,
  DEFAULT_RUBRIC_WEIGHTS,
  RUBRIC_DIMENSIONS,
  ScenarioSchema,
} from "@/lib/scenarios/schema";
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

  it("uses its track's timers: 10 + 20 for practice, the real assessment's 15 + 30 otherwise", () => {
    expect(scenario.timers).toEqual(
      scenario.track === "practice"
        ? { part1Minutes: 10, part2Minutes: 20 }
        : { part1Minutes: 15, part2Minutes: 30 }
    );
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

describe("rubric weights", () => {
  const raw = JSON.parse(readFileSync(path.join(root, ids[0] as string, "scenario.json"), "utf8"));

  it("seeds weight every current rubric dimension explicitly", () => {
    for (const id of ids) {
      const json = JSON.parse(readFileSync(path.join(root, id, "scenario.json"), "utf8"));
      expect(Object.keys(json.rubricWeights).sort()).toEqual([...RUBRIC_DIMENSIONS].sort());
    }
  });

  it("loads a scenario written for the older rubric with the default weights", () => {
    const older = {
      ...raw,
      rubricWeights: { client_questioning: 1, code_correctness: 1.5, time_management: 0.5 },
    };
    expect(ScenarioSchema.parse(older).rubricWeights).toEqual(DEFAULT_RUBRIC_WEIGHTS);
  });
});
