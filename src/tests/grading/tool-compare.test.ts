import { describe, expect, it } from "vitest";
import {
  compareToolResult,
  parseLint,
  parseToolEnvelope,
  scoreToolRun,
} from "@/lib/grading/tool-compare";
import type { ToolTest } from "@/lib/scenarios/schema";
import { TOOL_RESULT_MARKER, type ToolRunEnvelope } from "../../../shared/runner.ts";

describe("compareToolResult", () => {
  it("passes deep-equal results and ignores dict key order", () => {
    expect(compareToolResult({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toEqual({
      pass: true,
      diff: null,
    });
  });

  it("accepts numbers within 0.005 and rejects anything further", () => {
    expect(compareToolResult({ total: 10.25 }, { total: 10.254 }).pass).toBe(true);
    expect(compareToolResult(3, 3.0).pass).toBe(true);
    const off = compareToolResult({ total: 10.25 }, { total: 10.26 });
    expect(off.pass).toBe(false);
    expect(off.diff).toBe('result["total"]: expected 10.25, got 10.26');
  });

  it("treats list order as significant", () => {
    const result = compareToolResult({ groups: [["A", "B"]] }, { groups: [["B", "A"]] });
    expect(result.diff).toBe('result["groups"][0][0]: expected "A", got "B"');
  });

  it("reports missing and extra items and keys", () => {
    expect(compareToolResult([1, 2], [1]).diff).toBe(
      "result: expected 2 items, got 1, first missing 2"
    );
    expect(compareToolResult([1], [1, 5]).diff).toBe(
      "result: expected 1 items, got 2, first extra 5"
    );
    expect(compareToolResult({ a: 1 }, {}).diff).toBe('result: missing key "a"');
    expect(compareToolResult({}, { b: 1 }).diff).toBe('result: unexpected key "b"');
  });

  it("never treats booleans as numbers, or strings as numbers", () => {
    expect(compareToolResult(1, true).diff).toBe("result: expected a number 1, got a bool true");
    expect(compareToolResult(5, "5").pass).toBe(false);
    expect(compareToolResult({ groups: [] }, ["x"]).diff).toBe(
      "result: expected a dict, got a list"
    );
  });

  it("cuts long values in the diff", () => {
    const diff = compareToolResult("x".repeat(200), "y").diff ?? "";
    expect(diff.length).toBeLessThan(120);
    expect(diff).toContain("…");
  });
});

const tests: ToolTest[] = [
  { name: "one", sample: true, rows: { rows: ["A"] }, expected: { n: 1 } },
  { name: "two", sample: true, rows: { rows: ["B"] }, expected: { n: 2 } },
  { name: "three", sample: true, rows: { rows: "all" }, expected: { n: 3 } },
];
const okRun = { exitCode: 0, killReason: null, stderr: "" };

function envelope(cases: ToolRunEnvelope["cases"], importError: string | null = null) {
  return {
    lint: { ok: true, message: "No problems Python would stop on", line: null },
    importError,
    cases,
    printed: "",
  };
}

describe("scoreToolRun", () => {
  it("passes, fails and explains each case", () => {
    const scored = scoreToolRun(
      envelope([
        { name: "one", status: "ok", result: { n: 1 }, error: null },
        { name: "two", status: "ok", result: { n: 5 }, error: null },
        { name: "three", status: "error", result: null, error: "Line 4: KeyError: 'amt'" },
      ]),
      tests,
      okRun
    );
    expect(scored).toMatchObject({ passed: 1, total: 3, runError: null });
    expect(scored.cases.map((c) => [c.name, c.pass, c.reason])).toEqual([
      ["one", true, null],
      ["two", false, 'result["n"]: expected 2, got 5'],
      ["three", false, "Line 4: KeyError: 'amt'"],
    ]);
  });

  it("fails every case with the import error when server.py doesn't import", () => {
    const error = "Line 3: SyntaxError: invalid syntax";
    const scored = scoreToolRun(
      envelope(
        tests.map((t) => ({ name: t.name, status: "error" as const, result: null, error })),
        error
      ),
      tests,
      okRun
    );
    expect(scored.passed).toBe(0);
    expect(scored.runError).toBe(error);
    expect(scored.cases.every((c) => c.reason === error)).toBe(true);
  });

  it("reports a timed-out or crashed run on every case", () => {
    const timedOut = scoreToolRun(null, tests, {
      exitCode: null,
      killReason: "timeout",
      stderr: "",
    });
    expect(timedOut.cases.every((c) => c.status === "not-run")).toBe(true);
    expect(timedOut.runError).toBe("The test run timed out");
    const crashed = scoreToolRun(null, tests, {
      exitCode: 1,
      killReason: null,
      stderr: "Traceback\nMemoryError",
    });
    expect(crashed.runError).toBe("The test run crashed (exit 1): MemoryError");
  });

  it("counts a case the run never reported as failed", () => {
    const scored = scoreToolRun(
      envelope([{ name: "one", status: "ok", result: { n: 1 }, error: null }]),
      tests,
      okRun
    );
    expect(scored.passed).toBe(1);
    expect(scored.cases[1]).toMatchObject({ pass: false, status: "not-run", reason: "Not run" });
  });
});

describe("parseToolEnvelope", () => {
  it("reads the marker line, ignoring anything printed before it", () => {
    const body = envelope([]);
    const stdout = `hello\n${TOOL_RESULT_MARKER}${JSON.stringify(body)}\n`;
    expect(parseToolEnvelope(stdout)).toEqual(body);
    expect(parseLint(stdout)?.message).toBe("No problems Python would stop on");
  });

  it("returns null without a marker or with broken JSON", () => {
    expect(parseToolEnvelope("Traceback ...")).toBeNull();
    expect(parseToolEnvelope(`${TOOL_RESULT_MARKER}{oops`)).toBeNull();
  });
});
