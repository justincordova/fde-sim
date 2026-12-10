"use client";

import { Kbd } from "@/components/ui/kbd";
import { Shimmer } from "@/components/ui/shimmer";
import { StatusMark } from "@/components/ui/status-mark";
import type { TestRunDetail } from "@/lib/sessions/part2";
import { cn } from "@/utils/cn";

const show = (value: unknown) => JSON.stringify(value, null, 2) ?? "null";

/**
 * The latest sample test run: the lint line, then each case. While a new run is going, the
 * previous result stays (dimmed) under a progress line, so the panel doesn't collapse.
 */
export function TestResults({
  run,
  running,
  mod,
}: {
  run: TestRunDetail | null;
  running: boolean;
  mod: string;
}) {
  return (
    <div>
      {running && (
        <p className="sticky top-0 z-10 flex animate-fade-in items-center gap-3 border-b border-rule bg-sheet/95 px-3 py-2 backdrop-blur-sm">
          <Shimmer>Running the sample tests in a fresh container…</Shimmer>
        </p>
      )}
      {run ? (
        <div
          key={run.n}
          className={cn(
            "grid gap-3 p-3 text-[13px] transition-opacity duration-200",
            running ? "opacity-40" : "animate-fade-in"
          )}
        >
          <p className="flex items-center gap-2.5">
            <StatusMark status={run.passed === run.total ? "ok" : "fail"} />
            <span className="font-medium">
              Run {run.n}: {run.passed} of {run.total} sample tests passed
            </span>
            {run.late && (
              <span className="text-flag">Ended after the deadline, so it doesn't count</span>
            )}
          </p>
          {run.lint && (
            <p className={cn("font-mono text-[12px]", run.lint.ok ? "text-ledger" : "text-stop")}>
              {run.lint.message}
            </p>
          )}
          {run.runError && <p className="text-stop">{run.runError}</p>}
          {run.cases.map((c) => (
            <details key={c.name} className="rounded border border-rule px-3 py-2" open={!c.pass}>
              <summary className="flex cursor-pointer items-center gap-2">
                <StatusMark status={c.pass ? "ok" : "fail"} />
                <span className="font-mono">{c.name}</span>
                {!c.pass && c.reason && c.status !== "error" && (
                  <span className="text-ink-muted">{c.reason}</span>
                )}
              </summary>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <p className="mb-1 text-[12px] text-ink-faint">Expected</p>
                  <pre className="max-h-48 overflow-auto rounded bg-paper px-2 py-1 font-mono text-[12px]">
                    {show(c.expected)}
                  </pre>
                </div>
                <div>
                  <p className="mb-1 text-[12px] text-ink-faint">
                    {c.status === "error" ? "Raised" : "Got"}
                  </p>
                  {/* An error is a sentence, so it wraps instead of scrolling sideways. */}
                  <pre
                    className={cn(
                      "max-h-48 overflow-auto rounded bg-paper px-2 py-1 font-mono text-[12px]",
                      c.status !== "ok" && "whitespace-pre-wrap break-words text-stop"
                    )}
                  >
                    {c.status === "ok" ? show(c.actual) : (c.reason ?? c.status)}
                  </pre>
                </div>
              </div>
            </details>
          ))}
          {run.printed && (
            <div>
              <p className="mb-1 text-[12px] text-ink-faint">Printed</p>
              <pre className="max-h-40 overflow-auto rounded bg-paper px-3 py-2 font-mono text-[12px]">
                {run.printed}
              </pre>
            </div>
          )}
        </div>
      ) : (
        !running && (
          <p className="flex flex-wrap items-center gap-1 p-3 text-[13px] text-ink-faint">
            Check your tool with Run sample tests or <Kbd>{mod}</Kbd>
            <Kbd>↵</Kbd>. Each sample case and the lint line appear here.
          </p>
        )
      )}
    </div>
  );
}
