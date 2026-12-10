"use client";

import Link from "next/link";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/page-header";
import { Pill } from "@/components/ui/pill";
import { Shimmer } from "@/components/ui/shimmer";
import { Skeleton } from "@/components/ui/skeleton";
import type { HistoryItem } from "@/lib/grading/history";
import { DIMENSION_LABELS } from "@/lib/grading/score";
import { RUBRIC_DIMENSIONS, type RubricDimension } from "@/lib/scenarios/schema";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";

const SHORT: Record<RubricDimension, string> = {
  problem_breakdown: "Plan",
  client_questions: "Client",
  coach_questions: "Coach",
  checking_work: "Checks",
  client_note: "Note",
  hidden_tests: "Tests",
};

/** Graded before the current rubric: none of its dimensions are in the grade. */
const olderRubric = (item: HistoryItem) =>
  item.grade !== null &&
  Object.keys(item.grade.dimensions).length > 0 &&
  RUBRIC_DIMENSIONS.every((d) => !(d in (item.grade?.dimensions ?? {})));

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const isOpen = (item: HistoryItem) =>
  item.state === "part1" || item.state === "between" || item.state === "part2";
// Demo grades (canned 3s) and grades on the older rubric would distort the trend.
const comparable = (item: HistoryItem, includeAbandoned: boolean) =>
  item.grade?.status === "complete" &&
  item.grade.overall !== null &&
  item.grade.graderModel !== "demo" &&
  !olderRubric(item) &&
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

const CHART_H = 160;
const PAD = { top: 12, right: 16, bottom: 24, left: 28 };

/** Overall score per graded session, oldest to newest, as a line over a soft fill. */
function Progress({
  items,
  latestModel,
  toggle,
}: {
  items: HistoryItem[];
  latestModel: string | null;
  /** The "chart abandoned sessions too" switch, kept in the chart's own header. */
  toggle?: ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const box = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // The card stays when there's no trend yet, so toggling what's charted never moves the page.
  if (items.length < 2) {
    return (
      <Card title="Overall score over time" actions={toggle}>
        <p className="text-[13.5px] text-ink-muted">
          Finish two graded sessions to see a trend. Demo grades aren't charted.
        </p>
      </Card>
    );
  }
  const ordered = [...items].reverse();
  const models = new Set(ordered.map((i) => i.grade?.graderModel));
  const innerW = Math.max(0, width - PAD.left - PAD.right);
  const innerH = CHART_H - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left + (ordered.length === 1 ? innerW / 2 : (i / (ordered.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / 5) * innerH;
  const points = ordered.map((item, i) => ({ item, x: x(i), y: y(item.grade?.overall ?? 0) }));
  const line = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const area = `${line} L${x(ordered.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const active = hover === null ? null : points[hover];

  return (
    <Card
      title="Overall score over time"
      description={`${ordered.length} graded sessions`}
      actions={
        <span className="flex items-center gap-4">
          {models.size > 1 && (
            <Pill tone="flag">Mixed graders: hollow points used another model</Pill>
          )}
          {toggle}
        </span>
      }
      bodyClassName="px-3 pt-3 pb-2"
    >
      <div ref={box} className="relative" style={{ height: CHART_H }}>
        {width > 0 && (
          <svg width={width} height={CHART_H} role="img" aria-label="Overall score by session">
            <defs>
              <linearGradient id="score-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--ledger)" stopOpacity="0.22" />
                <stop offset="100%" stopColor="var(--ledger)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 1, 2, 3, 4, 5].map((v) => (
              <g key={v}>
                <line
                  x1={PAD.left}
                  x2={width - PAD.right}
                  y1={y(v)}
                  y2={y(v)}
                  stroke="var(--rule)"
                  strokeDasharray={v === 0 ? undefined : "2 4"}
                />
                <text
                  x={PAD.left - 10}
                  y={y(v) + 3.5}
                  textAnchor="end"
                  className="fill-ink-faint font-mono text-[10px]"
                >
                  {v}
                </text>
              </g>
            ))}
            <path d={area} fill="url(#score-fill)" className="animate-fade-in" />
            <path
              d={line}
              fill="none"
              stroke="var(--ledger)"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              pathLength={1}
              className="[animation:line-draw_900ms_var(--ease-out)_both] [stroke-dasharray:1]"
            />
            {points.map((p, i) => {
              const other = p.item.grade?.graderModel !== latestModel;
              return (
                <circle
                  key={p.item.id}
                  cx={p.x}
                  cy={p.y}
                  r={hover === i ? 5 : 3.5}
                  fill={other ? "var(--sheet)" : "var(--ledger)"}
                  stroke="var(--ledger)"
                  strokeWidth={other ? 1.5 : 2}
                  className="transition-[r] duration-150"
                />
              );
            })}
          </svg>
        )}
        {/* Hover columns: one per point, so the nearest session is easy to hit. */}
        <div
          className="absolute inset-0 flex"
          style={{ paddingLeft: PAD.left, paddingRight: PAD.right }}
        >
          {points.map((p, i) => (
            <Link
              key={p.item.id}
              href={`/sessions/${p.item.id}`}
              className="h-full flex-1"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            >
              <span className="sr-only">
                {p.item.scenarioTitle}: {(p.item.grade?.overall ?? 0).toFixed(1)}
              </span>
            </Link>
          ))}
        </div>
        {active && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full animate-fade-in rounded-lg border border-rule bg-sheet px-3 py-2 text-[12px] whitespace-nowrap shadow-float"
            style={{ left: active.x, top: active.y - 10 }}
          >
            <span className="font-mono text-[14px] font-medium tabular-nums">
              {(active.item.grade?.overall ?? 0).toFixed(1)}
            </span>
            <span className="ml-2 text-ink-muted">{active.item.scenarioTitle}</span>
            <span className="block text-ink-faint">
              {dateFormat.format(new Date(active.item.createdAt))}
              {active.item.grade?.graderModel !== latestModel &&
                `, graded by ${active.item.grade?.graderModel}`}
            </span>
          </div>
        )}
      </div>
    </Card>
  );
}

export function HistoryList() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includeAbandoned, setIncludeAbandoned] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await api<{ sessions: HistoryItem[] }>("/api/history")).sessions);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep "Grading…" rows moving to their score without a manual reload.
  const grading = items?.some((i) => i.grading) ?? false;
  useEffect(() => {
    if (!grading) return;
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [grading, load]);

  if (error && !items) {
    return (
      <div role="alert" className="mt-8">
        <p className="text-[15px] text-stop">Couldn't load your sessions: {error}</p>
        <Button className="mt-4" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!items) return <HistorySkeleton />;
  if (items.length === 0) {
    return (
      <div className="mt-10 animate-fade-in rounded-md border border-dashed border-rule-strong px-8 py-12 text-center">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">No sessions yet</h2>
        <p className="mx-auto mt-1 max-w-[46ch] text-[14px] text-ink-muted">
          Finished sessions show up here with their grade, and your scores over time once you have
          two.
        </p>
        <Link href="/" className={buttonClass("primary", "mt-5")}>
          Pick a scenario
        </Link>
      </div>
    );
  }

  const progress = items.filter((i) => comparable(i, includeAbandoned));
  const latestModel = progress[0]?.grade?.graderModel ?? null;
  const hasAbandoned = items.some((i) => i.state === "abandoned");

  return (
    <div className="mt-8 grid gap-5">
      <Progress
        items={progress}
        latestModel={latestModel}
        toggle={
          hasAbandoned ? (
            <label className="flex items-center gap-2 text-[12.5px] text-ink-muted">
              <input
                type="checkbox"
                checked={includeAbandoned}
                onChange={(e) => setIncludeAbandoned(e.target.checked)}
                className="accent-[var(--ledger)]"
              />
              Include abandoned
            </label>
          ) : undefined
        }
      />
      <Card
        title="Sessions"
        description={`${items.length} in total, newest first`}
        bodyClassName="p-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="border-b border-rule bg-sheet-2/50 text-left text-[12px] text-ink-faint">
                <th className="py-2.5 pr-4 pl-5 font-normal">Date</th>
                <th className="py-2.5 pr-4 font-normal">Scenario</th>
                <th className="py-2.5 pr-4 font-normal">Track</th>
                <th className="py-2.5 pr-4 text-right font-normal">Overall</th>
                {RUBRIC_DIMENSIONS.map((d) => (
                  <th
                    key={d}
                    className="py-2.5 pr-3 text-right font-normal"
                    title={DIMENSION_LABELS[d]}
                  >
                    {SHORT[d]}
                  </th>
                ))}
                <th className="py-2.5 pr-5 pl-3 font-normal">Grader</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={item.id}
                  className="border-b border-rule align-baseline transition-colors duration-100 last:border-b-0 hover:bg-sheet-2/60"
                >
                  <td className="py-3 pr-4 pl-5 whitespace-nowrap text-ink-muted">
                    {dateFormat.format(new Date(item.createdAt))}
                  </td>
                  <td className="py-2.5 pr-4">
                    <Link
                      href={`/sessions/${item.id}`}
                      className="font-medium transition-colors hover:text-ledger"
                    >
                      {item.scenarioTitle}
                    </Link>
                    {item.state === "abandoned" && (
                      <Pill tone="flag" className="ml-2">
                        Abandoned
                      </Pill>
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
                    {item.track === "practice" ? "Practice" : "Assessment"}
                    {!item.timersEnabled && ", untimed"}
                  </td>
                  <td className="py-2.5 pr-4 text-right">
                    {item.grading ? (
                      <Shimmer className="text-[12.5px]">Grading…</Shimmer>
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
                  {olderRubric(item) ? (
                    <td
                      colSpan={RUBRIC_DIMENSIONS.length}
                      className="py-2.5 pr-3 text-right text-[12.5px] text-ink-faint"
                      title="Graded on an older rubric. Open the session to see its scores."
                    >
                      Older rubric
                    </td>
                  ) : (
                    RUBRIC_DIMENSIONS.map((d) => (
                      <td key={d} className="py-2.5 pr-3 text-right text-[13px]">
                        <Score value={item.grade?.dimensions[d]} />
                      </td>
                    ))
                  )}
                  <td className="py-3 pr-5 pl-3 font-mono text-[12px] text-ink-faint">
                    {item.grade?.graderModel ?? ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div aria-busy="true" className="mt-8 grid gap-5">
      <span className="sr-only" role="status">
        Loading your sessions
      </span>
      <Skeleton className="h-[232px] w-full rounded-xl" />
      <div className="rounded-xl border border-rule bg-sheet">
        <div className="border-b border-rule px-5 py-4">
          <Skeleton className="h-4 w-24" />
        </div>
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="flex items-center gap-6 border-b border-rule px-5 py-3.5 last:border-b-0"
          >
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3.5 w-64" />
            <Skeleton className="h-3.5 w-16" />
            <span className="flex-1" />
            <Skeleton className="h-3.5 w-80" />
          </div>
        ))}
      </div>
    </div>
  );
}
