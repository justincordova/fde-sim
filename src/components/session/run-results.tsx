"use client";

import type { RunDetail } from "@/lib/sessions/part2";
import { cn } from "@/utils/cn";

function describe(run: RunDetail): { text: string; tone: "ok" | "fail" | "warn" } {
  if (run.killReason === "timeout") return { text: "Stopped: took longer than 30 s", tone: "fail" };
  if (run.killReason === "deadline") return { text: "Stopped at the deadline", tone: "warn" };
  if (run.killReason === "disk" || run.outputTooLarge)
    return { text: "Stopped: output too large", tone: "fail" };
  if (run.exitCode === 0) return { text: "Finished", tone: "ok" };
  return { text: `Failed with exit code ${run.exitCode}`, tone: "fail" };
}

export function RunResults({ run, running }: { run: RunDetail | null; running: boolean }) {
  if (running)
    return <p className="p-3 text-[13px] text-ink-faint">Running main.py in a fresh container…</p>;
  if (!run) {
    return (
      <p className="p-3 text-[13px] text-ink-faint">
        Run your code with Run or ⌘/Ctrl+Enter. Output, errors and the files it writes appear here.
      </p>
    );
  }
  const status = describe(run);
  const seconds = ((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000).toFixed(1);
  return (
    <div className="grid gap-3 p-3 text-[13px]">
      <p className="flex items-baseline gap-3">
        <span
          className={cn(
            "font-medium",
            status.tone === "ok" && "text-ledger",
            status.tone === "fail" && "text-stop",
            status.tone === "warn" && "text-flag"
          )}
        >
          Run {run.n}: {status.text}
        </span>
        <span className="text-ink-faint">{seconds} s</span>
        {run.late && (
          <span className="text-flag">Ended after the deadline, so it isn't graded</span>
        )}
      </p>
      {run.stdout && (
        <div>
          <p className="mb-1 text-[12px] text-ink-faint">
            Output{run.stdoutTruncated && " (cut off at 200 KB)"}
          </p>
          <pre className="max-h-56 overflow-auto rounded bg-paper px-3 py-2 font-mono text-[12px] leading-snug">
            {run.stdout}
          </pre>
        </div>
      )}
      {run.stderr && (
        <div>
          <p className="mb-1 text-[12px] text-ink-faint">
            Errors{run.stderrTruncated && " (cut off at 200 KB)"}
          </p>
          <pre className="max-h-56 overflow-auto rounded bg-stop-soft px-3 py-2 font-mono text-[12px] leading-snug text-stop">
            {run.stderr}
          </pre>
        </div>
      )}
      {run.outputs.length === 0 ? (
        <p className="text-ink-muted">No files written to output/.</p>
      ) : (
        run.outputs.map((file) => (
          <div key={file.path}>
            <p className="mb-1 text-[12px] text-ink-faint">
              <span className="font-mono text-ink">{file.path}</span>
              {file.csv &&
                `: ${file.csv.rowCount.toLocaleString()} rows, first ${file.csv.rows.length} shown`}
            </p>
            {file.csv && (
              <div className="max-h-56 overflow-auto rounded border border-rule">
                <table className="border-collapse font-mono text-[12px]">
                  <thead className="sticky top-0 bg-paper">
                    <tr>
                      {file.csv.columns.map((c) => (
                        <th
                          key={c}
                          scope="col"
                          className="px-2 py-1 text-left font-medium whitespace-nowrap"
                        >
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {file.csv.rows.map((row, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: fixed preview rows
                      <tr key={i}>
                        {row.map((cell, j) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: positional columns
                          <td key={j} className="px-2 py-0.5 whitespace-pre">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
