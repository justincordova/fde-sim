"use client";

import { ArrowUpRight, Gauge, History, Play, Target, Trophy } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Mark } from "@/components/brand/logo";
import { ScenarioList } from "@/components/scenarios/scenario-list";
import { buttonClass } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { HistoryItem } from "@/lib/grading/history";
import { DIMENSION_LABELS } from "@/lib/grading/score";
import { RUBRIC_DIMENSIONS, type RubricDimension } from "@/lib/scenarios/schema";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";

interface Current {
  id: string;
  title: string;
  state: "part1" | "between" | "part2";
  step: number;
}

const scoreTone = (n: number) => (n >= 3.5 ? "text-ledger" : n < 2.5 ? "text-stop" : "text-ink");

function Hero({ current }: { current: Current | null }) {
  return (
    <section className="brand-texture relative overflow-hidden rounded-2xl border border-rule bg-sheet px-10 py-10 shadow-card">
      <div className="relative z-10 max-w-[600px]">
        <p className="inline-flex items-center gap-2 rounded-full border border-ledger/25 bg-ledger-soft px-2.5 py-1 text-[12px] font-medium text-ledger">
          <span className="size-1.5 rounded-full bg-ledger" />
          Forward Deployed Engineer interview practice
        </p>
        <h1 className="mt-5 text-[34px] leading-[1.1] font-semibold tracking-[-0.035em] text-balance">
          Practice the whole client engagement, against the clock.
        </h1>
        <p className="mt-3.5 max-w-[56ch] text-[15px] leading-relaxed text-pretty text-ink-muted">
          Interview a client who only answers what you ask, check an AI assistant that's sometimes
          wrong, then build the tool in Python. Code decides what's right; AI explains the rest.
        </p>
        <div className="mt-7 flex flex-wrap items-center gap-2.5">
          {current ? (
            <Link href={`/sessions/${current.id}`} className={buttonClass("primary", "h-9 px-4")}>
              <Play className="size-3.5" strokeWidth={2.2} />
              Resume your session
            </Link>
          ) : (
            <a href="#scenarios-heading" className={buttonClass("primary", "h-9 px-4")}>
              <Play className="size-3.5" strokeWidth={2.2} />
              Pick a scenario
            </a>
          )}
          <Link href="/history" className={buttonClass("secondary", "h-9 px-4")}>
            <History className="size-3.5" strokeWidth={2} />
            Your history
          </Link>
        </div>
      </div>
      {/* The mark, large and quiet, anchoring the right side. */}
      <div
        aria-hidden="true"
        className="absolute top-1/2 right-12 hidden -translate-y-1/2 lg:block"
      >
        <div className="absolute inset-[-28px] rounded-full bg-ledger/10 blur-2xl" />
        <Mark
          size={168}
          className="relative opacity-95 drop-shadow-[0_12px_24px_rgb(var(--shadow-tint)/0.12)]"
        />
      </div>
    </section>
  );
}

function Stat({
  label,
  Icon,
  children,
  detail,
  index,
}: {
  label: string;
  Icon: typeof Gauge;
  children: React.ReactNode;
  detail: React.ReactNode;
  index: number;
}) {
  return (
    <div
      className="animate-rise-in rounded-xl border border-rule bg-sheet px-5 py-4 shadow-card"
      style={{ animationDelay: `${80 + index * 50}ms` }}
    >
      <p className="flex items-center gap-1.5 font-mono text-[11px] tracking-[0.06em] text-ink-faint uppercase">
        <Icon className="size-3.5" strokeWidth={1.8} />
        {label}
      </p>
      <div className="mt-2 font-mono text-[26px] leading-none font-medium tracking-[-0.03em] tabular-nums">
        {children}
      </div>
      <p className="mt-2 truncate text-[12.5px] text-ink-muted">{detail}</p>
    </div>
  );
}

function Stats({ items }: { items: HistoryItem[] | null }) {
  if (!items) {
    return (
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[108px] rounded-xl" />
        ))}
      </div>
    );
  }
  const graded = items.filter(
    (i) => i.state === "finished" && i.grade?.status === "complete" && i.grade.overall !== null
  );
  if (graded.length === 0) {
    return (
      <div className="mt-5 flex items-center gap-4 rounded-xl border border-dashed border-rule-strong px-6 py-5">
        <Trophy className="size-5 shrink-0 text-ink-faint" strokeWidth={1.6} />
        <p className="text-[14px] text-ink-muted">
          Your scores show up here once you finish and get a grade: latest, best, and the area to
          work on next.
        </p>
      </div>
    );
  }
  const overall = (i: HistoryItem) => i.grade?.overall ?? 0;
  const [latest, previous] = graded;
  const best = graded.reduce((a, b) => (overall(b) > overall(a) ? b : a));
  const delta = latest && previous ? overall(latest) - overall(previous) : null;
  const averages = RUBRIC_DIMENSIONS.map((d) => {
    const values = graded
      .map((i) => i.grade?.dimensions[d])
      .filter((v): v is number => typeof v === "number");
    return {
      d,
      avg: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
    };
  }).filter((x): x is { d: RubricDimension; avg: number } => x.avg !== null);
  const focus = averages.reduce<{ d: RubricDimension; avg: number } | null>(
    (low, x) => (low === null || x.avg < low.avg ? x : low),
    null
  );

  return (
    <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Stat label="Sessions" Icon={History} index={0} detail={`${items.length} started in total`}>
        {graded.length}
      </Stat>
      <Stat
        label="Latest"
        Icon={Gauge}
        index={1}
        detail={
          delta === null ? (
            latest?.scenarioTitle
          ) : (
            <span className={cn(delta > 0 ? "text-ledger" : delta < 0 ? "text-stop" : "")}>
              {delta > 0 ? "▲" : delta < 0 ? "▼" : "•"} {Math.abs(delta).toFixed(1)} vs. the one
              before
            </span>
          )
        }
      >
        <span className={scoreTone(overall(latest as HistoryItem))}>
          {overall(latest as HistoryItem).toFixed(1)}
        </span>
        <span className="text-[15px] text-ink-faint"> / 5</span>
      </Stat>
      <Stat label="Best" Icon={Trophy} index={2} detail={best.scenarioTitle}>
        <span className={scoreTone(overall(best))}>{overall(best).toFixed(1)}</span>
        <span className="text-[15px] text-ink-faint"> / 5</span>
      </Stat>
      <Stat
        label="Work on"
        Icon={Target}
        index={3}
        detail={focus ? `Average ${focus.avg.toFixed(1)} across your sessions` : "—"}
      >
        <span className="font-sans text-[17px] font-semibold tracking-[-0.02em]">
          {focus ? DIMENSION_LABELS[focus.d].split(" ").slice(0, 2).join(" ") : "—"}
        </span>
      </Stat>
    </div>
  );
}

function ResumeBanner({ current }: { current: Current }) {
  const where =
    current.state === "part1"
      ? `Part 1, step ${current.step} of 5`
      : current.state === "part2"
        ? "Part 2"
        : "Between parts";
  return (
    <Link
      href={`/sessions/${current.id}`}
      className="group mt-5 flex animate-rise-in items-center gap-4 rounded-xl border border-ledger/30 bg-ledger-soft/60 px-5 py-3.5 transition-[border-color,background-color] duration-200 hover:border-ledger/50 hover:bg-ledger-soft"
    >
      <span className="relative flex size-2">
        <span className="absolute inset-0 animate-ping rounded-full bg-ledger opacity-50 motion-reduce:hidden" />
        <span className="relative size-2 rounded-full bg-ledger" />
      </span>
      <span className="min-w-0 flex-1 text-[14px]">
        <span className="font-medium">{current.title}</span>
        <span className="ml-2 text-ink-muted">{where}</span>
      </span>
      <span className="flex items-center gap-1 text-[13px] font-medium text-ledger">
        Resume
        <ArrowUpRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </span>
    </Link>
  );
}

/** Home: who this is for, how you're doing, what's in progress, and what to play next. */
export function Dashboard() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [current, setCurrent] = useState<Current | null>(null);

  useEffect(() => {
    api<{ sessions: HistoryItem[] }>("/api/history")
      .then((r) => setItems(r.sessions))
      .catch(() => setItems([]));
    api<{ current: Current | null }>("/api/sessions")
      .then((r) => setCurrent(r.current))
      .catch(() => undefined);
  }, []);

  return (
    <main className="mx-auto max-w-[1120px] px-8 pt-8 pb-24">
      <Hero current={current} />
      {current && <ResumeBanner current={current} />}
      <Stats items={items} />
      <ScenarioList />
      <p className="mt-10 flex items-center justify-center gap-1.5 text-[12px] text-ink-faint">
        Runs on your machine. Python runs in throwaway Docker containers.
      </p>
    </main>
  );
}
