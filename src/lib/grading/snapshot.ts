// Which run's output gets graded, and which main.py gets reviewed. Pure, so it's unit-tested
// against scratch runs, failed runs and late runs.

export const RESULT_PATH = "output/result.csv";

export interface RunSummary {
  n: number;
  exitCode: number | null;
  late: boolean;
  outputMeta: Array<{ path: string; size: number; mtimeMs: number }>;
}

export type SnapshotKind =
  /** The last successful run that wrote output/result.csv. */
  | "result"
  /** The last run that wrote output/result.csv, though it exited with an error. */
  | "result-failed-run"
  /** No result.csv anywhere: the newest CSV from the last successful run that wrote one. */
  | "other-csv";

export interface GradedSnapshot {
  kind: SnapshotKind;
  runN: number;
  /** Path relative to the run folder, e.g. output/result.csv. */
  file: string;
  note: string | null;
}

const isCsv = (p: string) => p.toLowerCase().endsWith(".csv");
const wroteResult = (r: RunSummary) => r.outputMeta.some((m) => m.path === RESULT_PATH);

/**
 * Picks the graded snapshot (see SPEC, Timers and deadlines). Late runs never count, and a
 * run that wrote nothing never replaces an earlier one, because only runs that wrote a CSV
 * are candidates at all.
 */
export function chooseGradedSnapshot(runs: RunSummary[]): GradedSnapshot | null {
  const onTime = [...runs].filter((r) => !r.late).sort((a, b) => a.n - b.n);

  const success = onTime.filter((r) => r.exitCode === 0 && wroteResult(r)).at(-1);
  if (success) return { kind: "result", runN: success.n, file: RESULT_PATH, note: null };

  const failed = onTime.filter(wroteResult).at(-1);
  if (failed) {
    return {
      kind: "result-failed-run",
      runN: failed.n,
      file: RESULT_PATH,
      note: `Run ${failed.n} wrote output/result.csv but exited with code ${failed.exitCode ?? "none"}. Its result.csv was graded anyway.`,
    };
  }

  const anyCsv = onTime
    .filter((r) => r.exitCode === 0 && r.outputMeta.some((m) => isCsv(m.path)))
    .at(-1);
  if (anyCsv) {
    const newest = anyCsv.outputMeta
      .filter((m) => isCsv(m.path))
      .sort((a, b) => b.mtimeMs - a.mtimeMs || a.path.localeCompare(b.path))[0];
    if (newest) {
      return {
        kind: "other-csv",
        runN: anyCsv.n,
        file: newest.path,
        note: `No run wrote output/result.csv. The newest CSV from run ${anyCsv.n}, ${newest.path}, was graded instead.`,
      };
    }
  }
  return null;
}

export type ReviewedCodeSource = "graded-run" | "last-run" | "saved";

/** The main.py that the AI review and coach attribution look at. */
export function chooseReviewedRun(
  runs: RunSummary[],
  graded: GradedSnapshot | null
): { source: ReviewedCodeSource; runN: number | null } {
  if (graded) return { source: "graded-run", runN: graded.runN };
  const last = runs
    .filter((r) => !r.late)
    .sort((a, b) => a.n - b.n)
    .at(-1);
  if (last) return { source: "last-run", runN: last.n };
  return { source: "saved", runN: null };
}
