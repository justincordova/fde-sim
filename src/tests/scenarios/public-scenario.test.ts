import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ScenarioSchema } from "@/lib/scenarios/schema";
import { toPublicScenario } from "@/lib/scenarios/store";

const file = path.resolve(__dirname, "../../../scenarios/duplicate-invoice-payments/scenario.json");

describe("public scenario view", () => {
  it("keeps the late message and the example output server-side", () => {
    const scenario = ScenarioSchema.parse({
      ...JSON.parse(readFileSync(file, "utf8")),
      lateMessage: { atMinute: 8, content: "LATE-MESSAGE-TEXT" },
      exampleOutput: "EXAMPLE-OUTPUT-TEXT",
    });
    const publicJson = JSON.stringify(toPublicScenario("duplicate-invoice-payments", scenario));
    expect(publicJson).not.toContain("LATE-MESSAGE-TEXT");
    expect(publicJson).not.toContain("EXAMPLE-OUTPUT-TEXT");
    expect(publicJson).not.toContain("atMinute");
  });
});
