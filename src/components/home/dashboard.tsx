"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ScenarioList } from "@/components/scenarios/scenario-list";
import { Avatar } from "@/components/ui/avatar";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/page-header";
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
      <section className="border-t border-rule-strong pt-3">
        <p className="flex items-center gap-2 text-[13px] font-medium text-ledger">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-ledger" />
          In progress
        </p>
        <h2 className="mt-3 text-[24px] leading-tight font-semibold tracking-[-0.03em] text-balance">
          {current.title}
        </h2>
        <p className="mt-1.5 text-[14px] text-ink-muted">{status}</p>
        <Link href={`/sessions/${current.id}`} className={buttonClass("primary", "mt-5")}>
          Resume
        </Link>
      </section>
    );
  }
  if (!scenarios || !items) {
    return (
      <section className="border-t border-rule-strong pt-3">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="mt-3.5 h-7 w-80" />
        <SkeletonText lines={2} className="mt-3" />
        <Skeleton className="mt-5 h-8 w-32" />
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
      <section className="border-t border-rule-strong pt-3">
        <h2 className="text-[15px] font-semibold tracking-[-0.015em]">
          {checking ? "Checking scenarios…" : "Nothing to play yet"}
        </h2>
        <p className="mt-1 max-w-[60ch] text-[14px] leading-relaxed text-ink-muted">
          {checking
            ? "Each scenario's code is run once to check it. This takes a minute on first start."
            : "Scenarios become playable once they pass validation. Check Settings if they're stuck."}
        </p>
        {!checking && (
          <Link href="/settings" className={buttonClass("secondary", "mt-4")}>
            Open Settings
          </Link>
        )}
      </section>
    );
  }
  const played = plays(next.id);
  const best = played.reduce((m, i) => Math.max(m, i.grade?.overall ?? 0), 0);
  return (
    <section className="border-t border-rule-strong pt-3">
      <p className="text-[13px] font-medium text-ink-muted">
        {played.length === 0
          ? next.track === "practice"
            ? "Up next: a short warm-up"
            : "Up next: one you haven't played"
          : `Up next: played ${played.length} time${played.length === 1 ? "" : "s"}, best ${best.toFixed(1)}`}
      </p>
      <h2 className="mt-3 text-[24px] leading-tight font-semibold tracking-[-0.03em] text-balance">
        {next.title}
      </h2>
      {next.summary && (
        <p className="mt-1.5 max-w-[60ch] text-[14px] leading-relaxed text-ink-muted">
          {next.summary}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-4">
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

/** One statement line: a label with its detail on the left, the figure right-aligned. */
function Line({
  label,
  children,
  detail,
}: {
  label: string;
  children: React.ReactNode;
  detail: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="min-w-0">
        <span className="block text-[14px]">{label}</span>
        <span className="block truncate text-[13px] text-ink-muted">{detail}</span>
      </dt>
      <dd className="shrink-0 text-right text-[15px] font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/** Your record as a short ledger: four statement lines split by hairlines. */
function Record({ items }: { items: HistoryItem[] | null }) {
  if (!items) {
    return (
      <Card title="Your record" id="record-heading">
        <div className="divide-y divide-rule border-t border-rule">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between gap-4 py-3">
              <Skeleton className="h-3.5 w-36" />
              <Skeleton className="h-3.5 w-8" />
            </div>
          ))}
        </div>
      </Card>
    );
  }
  const graded = items.filter(finished);
  if (graded.length === 0) {
    return (
      <Card title="Your record" id="record-heading">
        <p className="max-w-[48ch] text-[14px] leading-relaxed text-ink-muted">
          No scores yet. Finish a session and its grade lands here, with your best score and the
          part of the rubric to work on.
        </p>
      </Card>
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
    <Card title="Your record" id="record-heading">
      <dl className="divide-y divide-rule border-t border-rule">
        <Line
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
        </Line>
        <Line label="Best" detail={best.scenarioTitle}>
          <span className={scoreTone(overall(best))}>{overall(best).toFixed(1)}</span>
        </Line>
        <Line label="Graded sessions" detail={`${items.length} started`}>
          {graded.length}
        </Line>
        <Line
          label="Weakest area"
          detail={focus ? `Averaging ${focus.avg.toFixed(1)}` : "Not enough grades yet"}
        >
          {focus ? DIMENSION_LABELS[focus.d].replace(/ (of|and) .*/, "") : "—"}
        </Line>
      </dl>
    </Card>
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
        <p
          role="alert"
          className="mt-5 animate-fade-in rounded-md border border-stop/25 bg-stop-soft px-4 py-2.5 text-[14px] text-stop"
        >
          Couldn't load your past sessions, so this page may look empty: {historyError}
        </p>
      )}
      <div className="mt-8 grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <NextUp current={current} scenarios={scenarios} items={items} checking={checking} />
        <Record items={items} />
      </div>
      <ScenarioList />
    </main>
  );
}
