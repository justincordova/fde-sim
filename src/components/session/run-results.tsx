"use client";

import { useEffect, useState } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { Kbd } from "@/components/ui/kbd";
import { Shimmer } from "@/components/ui/shimmer";
import { StatusMark } from "@/components/ui/status-mark";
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

/** Seconds since the run started, so a slow run visibly makes progress. */
function Elapsed() {
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="font-mono text-[12px] text-ink-faint tabular-nums">
      {((now - startedAt) / 1000).toFixed(1)} s
    </span>
  );
}

/**
 * The latest run. While a new run is going, the previous result stays (dimmed) under a progress
 * line, so the panel doesn't collapse and jump back.
 */
export function RunResults({
  run,
  running,
  mod,
}: {
  run: RunDetail | null;
  running: boolean;
  mod: string;
}) {
  return (
    <div>
      {running && (
        <p className="sticky top-0 z-10 flex animate-fade-in items-center gap-3 border-b border-rule bg-sheet/95 px-3 py-2 backdrop-blur-sm">
          <Shimmer>Running main.py in a fresh container…</Shimmer>
          <Elapsed />
        </p>
      )}
      {run ? (
        <div
          key={run.n}
          className={cn(
            "transition-opacity duration-200",
            running ? "opacity-40" : "animate-fade-in"
          )}
        >
          <Result run={run} />
        </div>
      ) : (
        !running && (
          <p className="flex flex-wrap items-center gap-1 p-3 text-[13px] text-ink-faint">
            Run your code with Run or <Kbd>{mod}</Kbd>
            <Kbd>↵</Kbd>. Output, errors and the files it writes appear here.
          </p>
        )
      )}
    </div>
  );
}

function Output({
  title,
  text,
  truncated,
  error = false,
}: {
  title: string;
  text: string;
  truncated: boolean;
  error?: boolean;
}) {
  return (
    <div>
      <p className="mb-1 flex items-center justify-between text-[12px] text-ink-faint">
        <span>
          {title}
          {truncated && " (cut off at 200 KB)"}
        </span>
        <CopyButton text={text} what={`${title} copied`} />
      </p>
      <pre
        className={cn(
          "max-h-56 overflow-auto rounded px-3 py-2 font-mono text-[12px] leading-snug",
          error ? "bg-stop-soft text-stop" : "bg-paper"
        )}
      >
        {text}
      </pre>
    </div>
  );
}

function Result({ run }: { run: RunDetail }) {
  const status = describe(run);
  const seconds = ((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000).toFixed(1);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-3 text-[13px]">
      <p className="flex items-center gap-2.5">
        <StatusMark status={status.tone} />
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
        <span className="font-mono text-[12px] text-ink-faint tabular-nums">{seconds} s</span>
        {run.late && (
          <span className="text-flag">Ended after the deadline, so it isn't graded</span>
        )}
      </p>
      {run.stdout && <Output title="Output" text={run.stdout} truncated={run.stdoutTruncated} />}
      {run.stderr && (
        <Output title="Errors" text={run.stderr} truncated={run.stderrTruncated} error />
      )}
      {run.outputs.length === 0 ? (
        <p className="text-ink-muted">
          No files written to <code className="font-mono">output/</code>.
        </p>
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
                          className="border-b border-rule px-2 py-1 text-left font-medium whitespace-nowrap"
                        >
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {file.csv.rows.map((row, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: fixed preview rows
                      <tr key={i} className="odd:bg-paper/40">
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
