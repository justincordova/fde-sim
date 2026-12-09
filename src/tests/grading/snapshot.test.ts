import { describe, expect, it } from "vitest";
import { chooseGradedSnapshot, chooseReviewedRun, type RunSummary } from "@/lib/grading/snapshot";

const run = (
  n: number,
  exitCode: number | null,
  files: Array<[string, number]> = [],
  late = false
): RunSummary => ({
  n,
  exitCode,
  late,
  outputMeta: files.map(([path, mtimeMs]) => ({ path, size: 10, mtimeMs })),
});

describe("chooseGradedSnapshot", () => {
  it("picks the last successful run that wrote result.csv, ignoring later scratch runs", () => {
    const runs = [
      run(1, 0, [["output/result.csv", 1]]),
      run(2, 0, [["output/result.csv", 2]]),
      run(3, 0),
    ];
    expect(chooseGradedSnapshot(runs)).toMatchObject({ kind: "result", runN: 2, note: null });
  });

  it("never lets a debug CSV replace a real result.csv", () => {
    const runs = [run(1, 0, [["output/result.csv", 1]]), run(2, 0, [["output/debug.csv", 5]])];
    expect(chooseGradedSnapshot(runs)).toMatchObject({ runN: 1, file: "output/result.csv" });
  });

  it("falls back to a failed run's result.csv, with a note", () => {
    const runs = [run(1, 1, [["output/result.csv", 1]]), run(2, 0)];
    const snapshot = chooseGradedSnapshot(runs);
    expect(snapshot).toMatchObject({ kind: "result-failed-run", runN: 1 });
    expect(snapshot?.note).toContain("exited with code 1");
  });

  it("falls back to the newest CSV from the last successful run when no result.csv exists", () => {
    const runs = [
      run(1, 0, [
        ["output/a.csv", 5],
        ["output/b.csv", 9],
        ["output/log.txt", 20],
      ]),
    ];
    expect(chooseGradedSnapshot(runs)).toMatchObject({ kind: "other-csv", file: "output/b.csv" });
  });

  it("ignores runs that ended after the deadline", () => {
    const runs = [
      run(1, 0, [["output/result.csv", 1]]),
      run(2, 0, [["output/result.csv", 2]], true),
    ];
    expect(chooseGradedSnapshot(runs)?.runN).toBe(1);
    expect(chooseGradedSnapshot([run(1, 0, [["output/result.csv", 1]], true)])).toBeNull();
  });

  it("returns null when no run wrote a CSV", () => {
    expect(chooseGradedSnapshot([run(1, 0), run(2, 1)])).toBeNull();
    expect(chooseGradedSnapshot([])).toBeNull();
  });
});

describe("chooseReviewedRun", () => {
  it("reviews the graded run, else the last on-time run, else the saved file", () => {
    const runs = [run(1, 0, [["output/result.csv", 1]]), run(2, 1)];
    expect(chooseReviewedRun(runs, chooseGradedSnapshot(runs))).toEqual({
      source: "graded-run",
      runN: 1,
    });
    expect(chooseReviewedRun([run(1, 1), run(2, 1), run(3, 0, [], true)], null)).toEqual({
      source: "last-run",
      runN: 2,
    });
    expect(chooseReviewedRun([], null)).toEqual({ source: "saved", runN: null });
  });
});
