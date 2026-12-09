"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { HistoryItem } from "@/lib/grading/history";
import { DIMENSION_LABELS } from "@/lib/grading/score";
import { RUBRIC_DIMENSIONS, type RubricDimension } from "@/lib/scenarios/schema";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";

const SHORT: Record<RubricDimension, string> = {
  client_questioning: "Client",
  verification: "Verify",
  plan_concreteness: "Plan",
  note_clarity: "Note",
  code_correctness: "Code",
  time_management: "Time",
};

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const isOpen = (item: HistoryItem) =>
  item.state === "part1" || item.state === "between" || item.state === "part2";
const comparable = (item: HistoryItem, includeAbandoned: boolean) =>
  item.grade?.status === "complete" &&
  item.grade.overall !== null &&
  (item.state === "finished" || (includeAbandoned && item.state === "abandoned"));

function Score({ value, strong = false }: { value: number | null | undefined; strong?: boolean }) {
  if (value === null || value === undefined) return <span className="text-ink-faint">—</span>;
  return (
    <span
      className={cn(
        "font-mono tabular-nums",
        strong && "text-[15px] font-medium",
        value >= 3.5 ? "text-ledger" : value < 2.5 ? "text-stop" : "text-ink"
      )}
    >
      {value.toFixed(1)}
    </span>
  );
}

function Progress({ items, latestModel }: { items: HistoryItem[]; latestModel: string | null }) {
  if (items.length < 2) return null;
  const ordered = [...items].reverse();
  const models = new Set(ordered.map((i) => i.grade?.graderModel));
  return (
    <section
      aria-label="Progress"
      className="mt-8 rounded-md border border-rule bg-sheet px-5 py-4"
    >
      <div className="flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold">Overall score over time</h2>
        {models.size > 1 && (
          <p className="text-[13px] text-flag">
            Graded by different models, so compare with care (marked ◦).
          </p>
        )}
      </div>
      <ol className="mt-4 flex h-28 items-end gap-2">
        {ordered.map((item) => {
          const overall = item.grade?.overall ?? 0;
          const otherModel = item.grade?.graderModel !== latestModel;
          return (
            <li key={item.id} className="flex h-full w-8 flex-col items-center justify-end gap-1">
              <span className="font-mono text-[11px] text-ink-muted">{overall.toFixed(1)}</span>
              <Link
                href={`/sessions/${item.id}`}
                title={`${item.scenarioTitle}, ${dateFormat.format(new Date(item.createdAt))}${otherModel ? `, graded by ${item.grade?.graderModel}` : ""}`}
                className={cn(
                  "w-full rounded-sm transition-colors",
                  otherModel
                    ? "border border-dashed border-ink-faint bg-paper hover:bg-rule"
                    : "bg-ledger hover:bg-ledger-strong"
                )}
                style={{ height: `${(overall / 5) * 100}%` }}
              >
                <span className="sr-only">
                  {item.scenarioTitle}: {overall.toFixed(1)}
                </span>
              </Link>
              <span className="text-[10px] text-ink-faint" aria-hidden="true">
                {otherModel ? "◦" : ""}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function HistoryList() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includeAbandoned, setIncludeAbandoned] = useState(false);

  useEffect(() => {
    api<{ sessions: HistoryItem[] }>("/api/history")
      .then((r) => setItems(r.sessions))
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) {
    return (
      <p role="alert" className="mt-8 text-[15px] text-stop">
        {error}
      </p>
    );
  }
  if (!items) return <p className="mt-8 text-[14px] text-ink-faint">Loading…</p>;
  if (items.length === 0) {
    return (
      <p className="mt-8 text-[15px] text-ink-muted">
        No sessions yet.{" "}
        <Link href="/" className="text-ledger underline underline-offset-2">
          Start one from Practice
        </Link>
        .
      </p>
    );
  }

  const progress = items.filter((i) => comparable(i, includeAbandoned));
  const latestModel = progress[0]?.grade?.graderModel ?? null;
  const hasAbandoned = items.some((i) => i.state === "abandoned");

  return (
    <div>
      <Progress items={progress} latestModel={latestModel} />
      {hasAbandoned && (
        <label className="mt-3 flex items-center gap-2 text-[13px] text-ink-muted">
          <input
            type="checkbox"
            checked={includeAbandoned}
            onChange={(e) => setIncludeAbandoned(e.target.checked)}
            className="accent-[var(--color-ledger)]"
          />
          Include abandoned sessions in the progress chart
        </label>
      )}

      <div className="mt-8 overflow-x-auto">
        <table className="w-full border-collapse text-[14px]">
          <thead>
            <tr className="border-b border-rule-strong text-left text-[12.5px] text-ink-faint">
              <th className="py-2 pr-4 font-normal">Date</th>
              <th className="py-2 pr-4 font-normal">Scenario</th>
              <th className="py-2 pr-4 font-normal">Mode</th>
              <th className="py-2 pr-4 text-right font-normal">Overall</th>
              {RUBRIC_DIMENSIONS.map((d) => (
                <th
                  key={d}
                  className="py-2 pr-3 text-right font-normal"
                  title={DIMENSION_LABELS[d]}
                >
                  {SHORT[d]}
                </th>
              ))}
              <th className="py-2 pl-3 font-normal">Grader</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-b border-rule align-baseline hover:bg-sheet">
                <td className="py-2.5 pr-4 whitespace-nowrap text-ink-muted">
                  {dateFormat.format(new Date(item.createdAt))}
                </td>
                <td className="py-2.5 pr-4">
                  <Link href={`/sessions/${item.id}`} className="font-medium hover:text-ledger">
                    {item.scenarioTitle}
                  </Link>
                  {item.state === "abandoned" && (
                    <span className="ml-2 text-[12px] text-flag">Abandoned</span>
                  )}
                  {isOpen(item) && (
                    <Link
                      href={`/sessions/${item.id}`}
                      className="ml-2 text-[12px] font-medium text-ledger underline underline-offset-2"
                    >
                      In progress, resume
                    </Link>
                  )}
                </td>
                <td className="py-2.5 pr-4 text-ink-muted">
                  {item.mode === "exam" ? "Exam" : "Practice"}
                  {!item.timersEnabled && ", untimed"}
                </td>
                <td className="py-2.5 pr-4 text-right">
                  {item.grading ? (
                    <span className="text-[12.5px] text-ink-faint">Grading…</span>
                  ) : item.gradingError && !item.grade ? (
                    <Link
                      href={`/sessions/${item.id}`}
                      title={item.gradingError}
                      className="text-[12.5px] text-stop underline underline-offset-2"
                    >
                      Grading failed, re-grade
                    </Link>
                  ) : item.grade?.status === "incomplete" ? (
                    <Link
                      href={`/sessions/${item.id}`}
                      className="text-[12.5px] text-flag underline underline-offset-2"
                    >
                      Incomplete, re-grade
                    </Link>
                  ) : (
                    <Score value={item.grade?.overall} strong />
                  )}
                </td>
                {RUBRIC_DIMENSIONS.map((d) => (
                  <td key={d} className="py-2.5 pr-3 text-right text-[13px]">
                    <Score value={item.grade?.dimensions[d]} />
                  </td>
                ))}
                <td className="py-2.5 pl-3 font-mono text-[12.5px] text-ink-muted">
                  {item.grade?.graderModel ?? ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
