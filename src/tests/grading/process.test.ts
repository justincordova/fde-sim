import { describe, expect, it } from "vitest";
import { coachGateStats, coachShare, timeWorkedMs } from "@/lib/grading/process";
import type { Session } from "@/lib/sessions/schema";

describe("coachShare", () => {
  const mine = "import pandas as pd\ndf = pd.read_csv('data/payments.csv')";

  it("credits only lines the coach added, not the user's own lines it echoed back", () => {
    const reply = `${mine}\ndf['vendor'] = df['vendor'].str.strip()\ndf.to_csv('output/result.csv')`;
    const final = `${mine}\ndf['vendor'] = df['vendor'].str.strip()\ndf.to_csv('output/result.csv')`;
    const share = coachShare(final, [{ before: mine, blocks: [reply] }]);
    expect(share).toMatchObject({ coachLines: 2, totalLines: 4 });
    expect(share.share).toBe(0.5);
  });

  it("matches retyped lines regardless of indentation and ignores trivial lines", () => {
    const block = "for row in rows:\n    total += row\nelse:";
    const final = "for row in rows:\n  total  +=  row\nelse:";
    expect(coachShare(final, [{ before: "", blocks: [block] }])).toMatchObject({
      coachLines: 2,
      totalLines: 2,
    });
  });

  it("is zero with no coach help", () => {
    expect(coachShare(mine, []).share).toBe(0);
  });
});

describe("timeWorkedMs", () => {
  it("subtracts paused time within the part", () => {
    const session = {
      part1: { startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:20:00Z", deadline: null },
      part2: { startedAt: null, endedAt: null, deadline: null },
      pauses: [
        { part: "part1", startedAt: "2026-01-01T00:05:00Z", endedAt: "2026-01-01T00:10:00Z" },
        { part: "part2", startedAt: "2026-01-01T01:00:00Z", endedAt: "2026-01-01T02:00:00Z" },
      ],
    } as unknown as Session;
    expect(timeWorkedMs(session, "part1")).toBe(15 * 60_000);
    expect(timeWorkedMs(session, "part2")).toBeNull();
  });
});

describe("coachGateStats", () => {
  it("counts explained, unexplained and general asks, and steps explained the first time", () => {
    const coach = (step: number | null, understood: boolean) => ({
      role: "coach",
      gate: { step, understood },
    });
    const stats = coachGateStats([
      { role: "user" },
      coach(1, true),
      coach(2, false),
      coach(2, true),
      coach(null, false),
      { role: "coach" },
      { role: "error" },
    ]);
    expect(stats).toEqual({
      judged: 4,
      explained: 2,
      unexplained: 1,
      general: 1,
      steps: [1, 2],
      explainedFirstTime: [1],
    });
  });
});
