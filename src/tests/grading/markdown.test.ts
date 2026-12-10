import { describe, expect, it } from "vitest";
import { codeFence, gradeMarkdown } from "@/lib/grading/markdown";
import type { Grade } from "@/lib/grading/types";

function grade(code: string, question: string): Grade {
  return {
    n: 1,
    scenarioTitle: "Test",
    sessionId: "s",
    session: { mode: "exam", state: "finished" },
    createdAt: "2026-12-10T00:00:00Z",
    graderModel: null,
    status: "complete",
    error: null,
    hiddenTests: null,
    overall: null,
    summary: null,
    dimensions: null,
    numbers: { status: "pending", claims: [] },
    unreliable: {
      enabled: true,
      injections: [
        {
          answerIndex: 0,
          question,
          naiveValue: 1,
          honestValue: 2,
          factId: null,
          ruling: "missed",
          explanation: "line one\nline two",
        },
      ],
    },
    process: {
      facts: [],
      runs: { total: 0, allPassed: 0 },
      coachRuns: 0,
      coachGate: null,
      coach: { coachLines: 0, totalLines: 0, share: 0 },
      time: {
        part1: { workedMs: null, aiWaitMs: null },
        part2: { workedMs: null, aiWaitMs: null },
      },
    },
    reviewedCode: { note: "Saved at hand-in.", code },
  } as unknown as Grade;
}

describe("gradeMarkdown", () => {
  it("fences server.py with more backticks than the code contains", () => {
    expect(codeFence("print(1)")).toBe("```");
    expect(codeFence('doc = """\n```python\nx\n```\n"""')).toBe("````");
    expect(codeFence("a = '`````'")).toBe("``````");
    const code = 'DOC = """\n```\nexample\n```\n"""';
    const md = gradeMarkdown(grade(code, "q"));
    expect(md).toContain(`\`\`\`\`python\n${code}\n\`\`\`\`\n`);
  });

  it("keeps a multi-line injection question on its list line", () => {
    const md = gradeMarkdown(grade("x = 1", "How many\nduplicates?"));
    const line = md.split("\n").find((l) => l.startsWith("- Answer #1"));
    expect(line).toContain('("How many duplicates?")');
    expect(line).toContain("line one line two");
  });
});
