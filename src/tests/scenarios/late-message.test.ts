import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ScenarioSchema } from "@/lib/scenarios/schema";

const repo = path.resolve(__dirname, "../../..");
const raw = JSON.parse(
  readFileSync(path.join(repo, "scenarios/duplicate-invoice-payments/scenario.json"), "utf8")
);

describe("late client message", () => {
  it("must be due before Part 1 ends, or it's never sent", () => {
    const at = (atMinute: number) =>
      ScenarioSchema.safeParse({
        ...raw,
        timers: { part1Minutes: 15, part2Minutes: 30 },
        lateMessage: { atMinute, content: "One more rule." },
      });
    expect(at(14.5).success).toBe(true);
    const late = at(15);
    expect(late.success).toBe(false);
    expect(late.error?.issues[0]?.path).toEqual(["lateMessage", "atMinute"]);
    expect(at(20).success).toBe(false);
  });

  it("is satisfied by every scenario on disk", () => {
    for (const root of ["scenarios", "scenarios.local"]) {
      const dir = path.join(repo, root);
      let ids: string[] = [];
      try {
        ids = readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => e.name);
      } catch {
        continue;
      }
      for (const id of ids) {
        const file = path.join(dir, id, "scenario.json");
        let scenario: unknown;
        try {
          scenario = JSON.parse(readFileSync(file, "utf8"));
        } catch {
          continue;
        }
        const result = ScenarioSchema.safeParse(scenario);
        expect(result.error?.issues ?? [], `${root}/${id}`).toEqual([]);
      }
    }
  });
});
