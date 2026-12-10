"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ScenarioList } from "@/components/scenarios/scenario-list";
import { Avatar } from "@/components/ui/avatar";
import { buttonClass } from "@/components/ui/button";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import type { HistoryItem } from "@/lib/grading/history";
import { DIMENSION_LABELS } from "@/lib/grading/score";
import {
  RUBRIC_DIMENSIONS,
  type RubricDimension,
  type ScenarioTrack,
} from "@/lib/scenarios/schema";
import { pickNextScenario } from "@/lib/ui/home";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";

interface Current {
  id: string;
  title: string;
  state: "part1" | "between" | "part2";
  deadline: string | null;
  pausedAt: string | null;
  serverNow: string;
}

/** Whole minutes left on the current part's clock when the session was loaded. */
function minutesLeft(current: Current): number | null {
  if (!current.deadline) return null;
  const from = Date.parse(current.pausedAt ?? current.serverNow);
  return Math.max(0, Math.ceil((Date.parse(current.deadline) - from) / 60_000));
}

interface ScenarioSummary {
  id: string;
  title: string;
  track: ScenarioTrack | null;
  summary: string | null;
  persona: { name: string; title: string; company: string } | null;
  timers: { part1Minutes: number; part2Minutes: number } | null;
  status: { playable: boolean };
}

const scoreTone = (n: number) => (n >= 3.5 ? "text-ledger" : n < 2.5 ? "text-stop" : "text-ink");
const finished = (i: HistoryItem) =>
  i.state === "finished" && i.grade?.status === "complete" && i.grade.overall !== null;

/**
 * What to do next: resume the open session, or suggest a scenario (a practice warm-up first,
 * then the one played least).
 */
const SCENARIO_POLL_MS = 3000;

function NextUp({
  current,
  scenarios,
  items,
  checking,
}: {
  current: Current | null;
  scenarios: ScenarioSummary[] | null;
  items: HistoryItem[] | null;
  /** Scenarios are still being validated, so more may become playable soon. */
  checking: boolean;
}) {
  if (current) {
    const left = current.state === "between" ? null : minutesLeft(current);
    const part = current.state === "part1" ? "Part 1" : "Part 2";
    // The clock keeps running while you're away, so this says so rather than "you stopped".
    const status = current.pausedAt
      ? current.state === "between"
        ? "Paused between parts."
        : `Paused in ${part}.`
      : current.state === "between"
        ? "Part 1 is handed in. Part 2 starts soon."
        : `${part} is running${left === null ? "" : `, about ${left} min left`}.`;
    return (
      <section className="flex flex-col rounded-xl border border-ledger/35 bg-sheet p-6">
        <p className="flex items-center gap-2 text-[12px] font-medium text-ledger">
          <span className="relative flex size-1.5">
            <span className="absolute inset-0 animate-ping rounded-full bg-ledger opacity-50 motion-reduce:hidden" />
            <span className="relative size-1.5 rounded-full bg-ledger" />
          </span>
          In progress
        </p>
        <h2 className="mt-2 text-[20px] leading-snug font-semibold tracking-[-0.025em]">
          {current.title}
        </h2>
        <p className="mt-1 text-[14px] text-ink-muted">{status}</p>
        <div className="flex-1" />
        <Link
          href={`/sessions/${current.id}`}
          className={buttonClass("primary", "mt-6 self-start")}
        >
          Resume
        </Link>
      </section>
    );
  }
  if (!scenarios || !items) {
    return (
      <section className="rounded-xl border border-rule bg-sheet p-6">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="mt-3 h-6 w-72" />
        <SkeletonText lines={2} className="mt-3" />
        <Skeleton className="mt-6 h-8 w-28" />
      </section>
    );
  }
  const plays = (id: string) => items.filter((i) => i.scenarioId === id && finished(i));
  const finishedPlays: Record<string, number> = {};
  for (const i of items.filter(finished))
    finishedPlays[i.scenarioId] = (finishedPlays[i.scenarioId] ?? 0) + 1;
  const next = pickNextScenario(scenarios, finishedPlays);
  if (!next) {
    return (
      <section className="rounded-xl border border-dashed border-rule-strong p-6">
        <h2 className="text-[17px] font-semibold">
          {checking ? "Checking scenarios…" : "Nothing to play yet"}
        </h2>
        <p className="mt-1 text-[14px] text-ink-muted">
          {checking
            ? "Each scenario's code is run once to check it. This takes a minute on first start."
            : "Scenarios become playable once they pass validation. Check Settings if they're stuck."}
        </p>
      </section>
    );
  }
  const played = plays(next.id);
  const best = played.reduce((m, i) => Math.max(m, i.grade?.overall ?? 0), 0);
  return (
    <section className="flex flex-col rounded-xl border border-rule bg-sheet p-6">
      <p className="text-[12px] text-ink-faint">
        {played.length === 0
          ? next.track === "practice"
            ? "Up next: a short warm-up"
            : "Up next: one you haven't played"
          : `Up next: played ${played.length} time${played.length === 1 ? "" : "s"}, best ${best.toFixed(1)}`}
      </p>
      <h2 className="mt-2 text-[20px] leading-snug font-semibold tracking-[-0.025em]">
        {next.title}
      </h2>
      {next.summary && (
        <p className="mt-1.5 max-w-[60ch] text-[14px] leading-relaxed text-ink-muted">
          {next.summary}
        </p>
      )}
      <div className="flex-1" />
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <Link href={`/scenarios/${next.id}`} className={buttonClass("primary")}>
          Set up a session
        </Link>
        {next.persona && (
          <span className="flex items-center gap-2 text-[13px] text-ink-muted">
            <Avatar name={next.persona.name} size={22} />
            {next.persona.name}, {next.persona.company}
          </span>
        )}
      </div>
    </section>
  );
}

function Figure({
  label,
  children,
  detail,
}: {
  label: string;
  children: React.ReactNode;
  detail: React.ReactNode;
}) {
  return (
    <div className="min-w-0 px-5 py-4">
      <p className="text-[12px] text-ink-faint">{label}</p>
      <div className="mt-1.5 font-mono text-[24px] leading-none font-medium tracking-[-0.03em] tabular-nums">
        {children}
      </div>
      <p className="mt-1.5 truncate text-[12.5px] text-ink-muted">{detail}</p>
    </div>
  );
}

/** Your record in one panel: four figures in a grid, split by hairlines. */
function Record({ items }: { items: HistoryItem[] | null }) {
  if (!items) return <Skeleton className="h-full min-h-[200px] rounded-xl" />;
  const graded = items.filter(finished);
  if (graded.length === 0) {
    return (
      <section className="flex flex-col justify-center rounded-xl border border-dashed border-rule-strong p-6">
        <h2 className="text-[15px] font-semibold">No scores yet</h2>
        <p className="mt-1 text-[13.5px] leading-relaxed text-ink-muted">
          Finish a session and its grade lands here, with your best score and the part of the rubric
          to work on.
        </p>
      </section>
    );
  }
  const overall = (i: HistoryItem) => i.grade?.overall ?? 0;
  const latest = graded[0] as HistoryItem;
  const previous = graded[1];
  const best = graded.reduce((a, b) => (overall(b) > overall(a) ? b : a));
  const delta = previous ? overall(latest) - overall(previous) : null;
  let focus: { d: RubricDimension; avg: number } | null = null;
  for (const d of RUBRIC_DIMENSIONS) {
    const values = graded
      .map((i) => i.grade?.dimensions[d])
      .filter((v): v is number => typeof v === "number");
    if (values.length === 0) continue;
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    if (!focus || avg < focus.avg) focus = { d, avg };
  }

  return (
    <section
      aria-label="Your record"
      className="grid grid-cols-2 rounded-xl border border-rule bg-sheet [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(-n+2)]:border-rule [&>*:nth-child(odd)]:border-r [&>*:nth-child(odd)]:border-rule"
    >
      <Figure
        label="Latest"
        detail={
          delta === null ? (
            latest.scenarioTitle
          ) : delta === 0 ? (
            "Same as the one before"
          ) : (
            <span className={delta > 0 ? "text-ledger" : "text-stop"}>
              {delta > 0 ? "Up" : "Down"} {Math.abs(delta).toFixed(1)} on the one before
            </span>
          )
        }
      >
        <span className={scoreTone(overall(latest))}>{overall(latest).toFixed(1)}</span>
      </Figure>
      <Figure label="Best" detail={best.scenarioTitle}>
        <span className={scoreTone(overall(best))}>{overall(best).toFixed(1)}</span>
      </Figure>
      <Figure label="Graded sessions" detail={`${items.length} started`}>
        {graded.length}
      </Figure>
      <Figure
        label="Weakest area"
        detail={focus ? `Averaging ${focus.avg.toFixed(1)}` : "Not enough grades yet"}
      >
        <span className="font-sans text-[16px] font-semibold tracking-[-0.02em]">
          {focus ? DIMENSION_LABELS[focus.d].replace(/ (of|and) .*/, "") : "—"}
        </span>
      </Figure>
    </section>
  );
}

/** Home: what's next, how you're doing, and every scenario. */
export function Dashboard() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [current, setCurrent] = useState<Current | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioSummary[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    api<{ sessions: HistoryItem[] }>("/api/history")
      .then((r) => setItems(r.sessions))
      .catch((err: Error) => {
        setItems([]);
        setHistoryError(err.message);
      });
    api<{ current: Current | null }>("/api/sessions")
      .then((r) => setCurrent(r.current))
      .catch(() => undefined);
  }, []);

  // Scenarios are checked in the background on first start, so keep the suggestion current
  // until that's done.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const load = () =>
      api<{
        scenarios: ScenarioSummary[];
        validation: { running: boolean; pending: string[] };
      }>("/api/scenarios")
        .then((r) => {
          if (stopped) return;
          setScenarios(r.scenarios);
          const busy = r.validation.running || r.validation.pending.length > 0;
          setChecking(busy);
          if (busy) timer = setTimeout(load, SCENARIO_POLL_MS);
        })
        .catch(() => {
          if (stopped) return;
          setScenarios((current) => current ?? []);
          setChecking(false);
        });
    void load();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  return (
    <main className="mx-auto max-w-[1120px] px-8 pt-10 pb-24">
      <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.03em]">Home</h1>
      <p className="mt-1.5 max-w-[64ch] text-[14.5px] leading-relaxed text-ink-muted">
        Each session is a client engagement in two timed parts: find out what the client actually
        needs, then build the tool in Python.
      </p>
      {historyError && (
        <p role="alert" className="mt-5 rounded-lg bg-stop-soft px-4 py-2.5 text-[14px] text-stop">
          Couldn't load your past sessions, so this page may look empty: {historyError}
        </p>
      )}
      <div className={cn("mt-7 grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]")}>
        <NextUp current={current} scenarios={scenarios} items={items} checking={checking} />
        <Record items={items} />
      </div>
      <ScenarioList />
    </main>
  );
}
