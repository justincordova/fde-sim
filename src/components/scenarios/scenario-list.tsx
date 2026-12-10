"use client";

import { ArrowRight, LayoutGrid, List, Timer } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button, buttonClass } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { Shimmer } from "@/components/ui/shimmer";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import type { Status } from "@/components/ui/status-mark";
import { toast } from "@/components/ui/toast";
import { groupByTrack } from "@/lib/ui/home";
import { safeStorage } from "@/lib/ui/safe-storage";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";
import { GenerateScenario } from "./generate-scenario";

interface ScenarioItem {
  id: string;
  title: string;
  domain: string | null;
  difficulty: "easy" | "medium" | "hard" | null;
  track: "practice" | "assessment" | null;
  summary: string | null;
  persona: { name: string; title: string; company: string } | null;
  timers: { part1Minutes: number; part2Minutes: number } | null;
  status: {
    local: boolean;
    seed: "seed" | "modified-seed" | "not-seed";
    review: "verified" | "unverified";
    hash: string;
    playable: boolean;
    generating: boolean;
    loadError: string | null;
    validation: { result: "passed" | "failed"; mode: string; errors: string[]; at: string } | null;
  };
}

interface ListResponse {
  scenarios: ScenarioItem[];
  validation: {
    running: boolean;
    current: string | null;
    pending: string[];
    infraError: string | null;
  };
}

const POLL_MS = 2000;
const VIEW_KEY = "fde-sim:scenario-view";

type View = "grid" | "list";

/** Cards slide to their new place; sizes snap, so text never stretches mid-move. */
const LAYOUT_SPRING = { type: "spring", duration: 0.38, bounce: 0 } as const;

function ViewToggle({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  const options = [
    { id: "grid" as const, label: "Grid view", Icon: LayoutGrid },
    { id: "list" as const, label: "List view", Icon: List },
  ];
  return (
    <fieldset className="m-0 flex h-9 min-w-0 items-center rounded-lg border border-rule bg-sheet p-0.5">
      <legend className="sr-only">Scenario layout</legend>
      {options.map(({ id, label, Icon }) => {
        const active = view === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            aria-label={label}
            title={label}
            onClick={() => onChange(id)}
            className={cn(
              "relative flex h-full w-8 items-center justify-center rounded-md transition-[color,transform] duration-150 active:scale-[0.94]",
              active ? "text-ink" : "text-ink-faint hover:text-ink"
            )}
          >
            {active && (
              <motion.span
                layoutId="scenario-view"
                aria-hidden="true"
                className="absolute inset-0 rounded-md bg-ink/[0.07]"
                transition={{ type: "spring", duration: 0.3, bounce: 0.15 }}
              />
            )}
            <Icon className="relative size-4" strokeWidth={1.8} />
          </button>
        );
      })}
    </fieldset>
  );
}

function describeStatus(item: ScenarioItem, validating: boolean): { status: Status; text: string } {
  if (item.status.generating) return { status: "pending", text: "Being generated…" };
  if (validating) return { status: "pending", text: "Validating…" };
  if (item.status.loadError) return { status: "fail", text: "Can't be loaded" };
  if (!item.status.validation) return { status: "pending", text: "Not validated yet" };
  if (item.status.validation.result === "failed")
    return { status: "fail", text: "Failed validation" };
  if (item.status.seed === "modified-seed") return { status: "warn", text: "Modified seed" };
  if (item.status.review === "unverified") return { status: "warn", text: "Ready, unverified" };
  return { status: "ok", text: "Ready" };
}

function ScenarioRow({
  item,
  index,
  validating,
  onRevalidate,
  onVerify,
  view,
  animateLayout,
}: {
  item: ScenarioItem;
  index: number;
  view: View;
  animateLayout: boolean;
  validating: boolean;
  onRevalidate: () => Promise<void>;
  onVerify: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<"verify" | "revalidate" | null>(null);
  const run = (which: "verify" | "revalidate", action: () => Promise<void>) => async () => {
    setBusy(which);
    await action();
    setBusy(null);
  };
  const { status, text } = describeStatus(item, validating);
  const errors = item.status.loadError
    ? [item.status.loadError]
    : (item.status.validation?.errors ?? []);
  const canVerify =
    item.status.seed === "not-seed" &&
    item.status.review === "unverified" &&
    item.status.validation?.result === "passed";

  const tone =
    status === "ok"
      ? "ledger"
      : status === "warn"
        ? "flag"
        : status === "fail"
          ? "stop"
          : "neutral";
  const busyStatus = validating || item.status.generating;

  const pills = (
    <>
      {item.difficulty && (
        <Pill tone={DIFFICULTY_TONE[item.difficulty]}>
          <span className="capitalize">{item.difficulty}</span>
        </Pill>
      )}
      {item.domain && <Pill>{item.domain}</Pill>}
      {item.status.local && <Pill>Local</Pill>}
    </>
  );
  const statusPill = (
    <Pill tone={tone} dot live={busyStatus}>
      {busyStatus ? <Shimmer className="text-[11.5px]">{text}</Shimmer> : text}
    </Pill>
  );
  const notices = (
    <>
      {errors.length > 0 && !validating && (
        <details className="disclosure mt-4 rounded-lg bg-stop-soft px-3.5 py-2.5 text-[13px] text-stop">
          <summary className="font-medium">
            {errors.length} problem{errors.length > 1 ? "s" : ""} found
          </summary>
          <ul className="mt-2 grid gap-1.5 font-mono text-[12px] leading-relaxed break-words whitespace-pre-wrap">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </details>
      )}
      {item.status.seed === "not-seed" &&
        item.status.review === "unverified" &&
        !item.status.generating &&
        !item.status.loadError && <ReviewChecklist id={item.id} />}
      {item.status.seed === "modified-seed" && (
        <p className="mt-3 text-[13px] text-flag">
          This seed was edited, so it's no longer trusted. Restore it with{" "}
          <code className="font-mono">git checkout scenarios/{item.id}</code>.
        </p>
      )}
    </>
  );
  const persona = item.persona && (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar name={item.persona.name} size={30} />
      <span className="min-w-0 text-[12.5px] leading-tight">
        <span className="block truncate font-medium text-ink">{item.persona.name}</span>
        <span className="block truncate text-ink-faint">
          {item.persona.title}, {item.persona.company}
        </span>
      </span>
    </span>
  );
  const timers = item.timers && (
    <span
      className="flex shrink-0 items-center gap-1 font-mono text-[12px] text-ink-faint tabular-nums"
      title="Default timers: Part 1 + Part 2"
    >
      <Timer className="size-3.5" strokeWidth={1.8} />
      {item.timers.part1Minutes}+{item.timers.part2Minutes}m
    </span>
  );
  const actions = (
    <>
      <Button
        variant="quiet"
        onClick={run("revalidate", onRevalidate)}
        busy={busy === "revalidate"}
        disabled={validating || item.status.generating}
        title="Run validation again"
        aria-label={`Re-validate ${item.title}`}
        className="px-2.5 text-[13px]"
      >
        Re-validate
      </Button>
      {view === "grid" && <span className="flex-1" />}
      {canVerify && (
        <Button busy={busy === "verify"} onClick={run("verify", onVerify)}>
          Mark verified
        </Button>
      )}
      {item.status.playable && !validating && (
        <Link
          href={`/scenarios/${item.id}`}
          aria-label={`Start ${item.title}`}
          className={buttonClass("primary", "group/start pr-3")}
        >
          Start
          <ArrowRight
            className="size-3.5 transition-transform duration-200 group-hover/start:translate-x-0.5"
            strokeWidth={2.2}
          />
        </Link>
      )}
    </>
  );

  return (
    <motion.li
      layout={animateLayout ? "position" : false}
      transition={LAYOUT_SPRING}
      className={cn(
        "group relative flex min-w-0 animate-rise-in flex-col rounded-xl border border-rule bg-sheet transition-[border-color,box-shadow] duration-200 hover:border-rule-strong hover:shadow-card",
        view === "grid" ? "p-5" : "px-5 py-4"
      )}
      // One entrance for the grid: cards settle in quick succession, only on first load.
      style={{ animationDelay: `${Math.min(index, 6) * 45}ms` }}
    >
      {view === "grid" ? (
        <div key="grid" className="flex flex-1 animate-fade-in flex-col">
          <div className="flex flex-wrap items-center gap-1.5">
            {pills}
            <span className="flex-1" />
            {statusPill}
          </div>
          <h4 className="mt-3.5 text-[17px] leading-snug font-semibold tracking-[-0.02em] text-pretty">
            {item.title}
          </h4>
          {item.summary && (
            <p className="mt-1.5 line-clamp-3 text-[14px] leading-relaxed text-ink-muted">
              {item.summary}
            </p>
          )}
          {notices}
          <div className="flex-1" />
          <div className="mt-5 flex items-center gap-3 border-t border-rule pt-4">
            <span className="min-w-0 flex-1">{persona}</span>
            {timers}
          </div>
          <div className="mt-4 flex items-center gap-2">{actions}</div>
        </div>
      ) : (
        <div key="list" className="min-w-0 animate-fade-in">
          <div className="flex items-center gap-5">
            <div className="min-w-0 flex-1">
              <h4 className="truncate text-[15.5px] leading-snug font-semibold tracking-[-0.015em]">
                {item.title}
              </h4>
              <div className="mt-1.5 flex min-w-0 items-center gap-1.5">
                <span className="flex shrink-0 items-center gap-1.5">{pills}</span>
                {item.summary && (
                  <p className="ml-1.5 min-w-0 truncate text-[13.5px] text-ink-muted">
                    {item.summary}
                  </p>
                )}
              </div>
            </div>
            <span className="hidden w-[220px] shrink-0 lg:block">{persona}</span>
            <span className="hidden md:block">{timers}</span>
            <span className="shrink-0">{statusPill}</span>
            <div className="flex shrink-0 items-center gap-2">{actions}</div>
          </div>
          {notices}
        </div>
      )}
    </motion.li>
  );
}

const DIFFICULTY_TONE = { easy: "ledger", medium: "neutral", hard: "flag" } as const;

const REVIEW_CHECKLIST = [
  "The brief reads like a real client, and the task fits in 15 + 30 minutes.",
  "Each hidden fact is something the client would plausibly know but leave out, and its reveal condition needs a specific question.",
  "solution.py and solution_tool.py apply exactly the rules in the hidden facts, and nothing the consultant couldn't learn.",
  "The data in data/*.csv looks realistic, and its mess matches what the brief warns about.",
  "The tool's docstring matches what the brief asks for, its test cases cover each hidden fact, and the answer key's numbers look right.",
];

function ReviewChecklist({ id }: { id: string }) {
  return (
    <details className="disclosure mt-4 rounded-lg border border-flag/30 bg-flag-soft/60 px-3.5 py-2.5 text-[13px]">
      <summary className="font-medium text-flag">Review before you trust it</summary>
      <p className="mt-2 text-ink-muted">
        This scenario wasn't written or checked by a person yet. Open{" "}
        <code className="font-mono">scenarios/{id}/</code> and check:
      </p>
      <ul className="mt-2 grid gap-1.5">
        {REVIEW_CHECKLIST.map((item) => (
          <li key={item} className="flex gap-2">
            <span aria-hidden="true" className="text-ink-faint">
              ☐
            </span>
            {item}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-ink-muted">
        After hand edits, use Re-validate. Once it passes and you're happy, mark it verified.
      </p>
    </details>
  );
}

export function ScenarioList() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [view, setView] = useState<View>("grid");
  // Restoring the saved view on load shouldn't animate; only the user's own switches do.
  const [animateLayout, setAnimateLayout] = useState(false);

  useEffect(() => {
    if (safeStorage.get(VIEW_KEY) === "list") setView("list");
  }, []);

  const changeView = (next: View) => {
    setAnimateLayout(true);
    setView(next);
    safeStorage.set(VIEW_KEY, next);
  };

  const load = useCallback(async () => {
    try {
      setData(await api<ListResponse>("/api/scenarios"));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const busy =
    data !== null &&
    (data.validation.running ||
      (data.validation.infraError === null && data.scenarios.some((s) => !s.status.validation)));

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [busy, load]);

  const act = async (path: string, body: unknown, done: string | null) => {
    try {
      await api(path, { method: "POST", body });
      await load();
      if (done) toast.success(done);
    } catch (err) {
      toast.error("That didn't work", { description: (err as Error).message });
    }
  };

  const validating = new Set(data ? [data.validation.current, ...data.validation.pending] : []);

  const tracks = groupByTrack(data?.scenarios ?? []);
  // Assessments always show, since they hold the tile that opens the generator.
  const groups = [
    {
      id: "practice" as const,
      title: "Practice",
      description: "Short warm-ups with one small file and a few rules. 10 + 20 minutes.",
      items: tracks.practice,
    },
    {
      id: "assessment" as const,
      title: "Assessments",
      description: "Full length, like the real test. 15 + 30 minutes.",
      items: tracks.assessment,
    },
  ].filter((g) => g.id === "assessment" || g.items.length > 0);

  const count = data?.scenarios.length ?? 0;
  const ready = data?.scenarios.filter((x) => x.status.playable).length ?? 0;

  return (
    <section aria-labelledby="scenarios-heading" className="mt-12">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h2 id="scenarios-heading" className="text-[18px] font-semibold tracking-[-0.02em]">
            Scenarios
          </h2>
          <p className="mt-0.5 text-[13px] text-ink-muted">
            {data ? `${ready} of ${count} ready to play` : "Checking scenarios…"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ViewToggle view={view} onChange={changeView} />
          <Button onClick={() => setGenerateOpen((o) => !o)} aria-expanded={generateOpen}>
            Generate a scenario
          </Button>
        </div>
      </div>
      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-6 rounded-xl border border-stop/25 bg-stop-soft px-4 py-3 text-[14px] text-stop"
        >
          <p>Couldn't load scenarios: {error}</p>
          <Button onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {data?.validation.infraError && (
        <p
          role="alert"
          className="mb-4 rounded-xl border border-flag/25 bg-flag-soft px-4 py-3 text-[14px] text-flag"
        >
          Scenarios can't be validated right now: {data.validation.infraError} Fix it in Settings
          and this page will retry.
        </p>
      )}
      <GenerateScenario
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        onChanged={() => void load()}
      />
      {!data && !error && <ScenarioSkeleton />}
      {data && data.scenarios.length === 0 && (
        <div className="rounded-xl border border-dashed border-rule-strong px-8 py-12 text-center">
          <p className="text-[15px] font-medium">No scenarios yet</p>
          <p className="mt-1 text-[14px] text-ink-muted">
            Generate one, or add a folder under <code className="font-mono">scenarios/</code>.
          </p>
        </div>
      )}
      {data && data.scenarios.length > 0 && (
        <div className="grid gap-10">
          {groups.map((group) => (
            <section key={group.id} aria-labelledby={`track-${group.id}`}>
              <div className="mb-3">
                <h3
                  id={`track-${group.id}`}
                  className="text-[15px] font-semibold tracking-[-0.015em]"
                >
                  {group.title}
                </h3>
                <p className="mt-0.5 text-[13px] text-ink-muted">{group.description}</p>
              </div>
              <ul className={cn("grid", view === "grid" ? "gap-4 md:grid-cols-2" : "gap-2.5")}>
                {group.items.map((item) => (
                  <ScenarioRow
                    key={item.id}
                    item={item}
                    index={data.scenarios.indexOf(item)}
                    view={view}
                    animateLayout={animateLayout}
                    validating={validating.has(item.id)}
                    onRevalidate={() => act(`/api/scenarios/${item.id}/validate`, undefined, null)}
                    onVerify={() =>
                      act(
                        `/api/scenarios/${item.id}/verify`,
                        { hash: item.status.hash },
                        `${item.title} marked verified`
                      )
                    }
                  />
                ))}
                {group.id === "assessment" && (
                  <motion.li
                    layout={animateLayout ? "position" : false}
                    transition={LAYOUT_SPRING}
                    className="min-w-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setGenerateOpen(true);
                        document
                          .getElementById("scenarios-heading")
                          ?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className={cn(
                        "flex w-full rounded-xl border border-dashed border-rule-strong text-left transition-[border-color,background-color] duration-200 hover:border-ledger/50 hover:bg-sheet",
                        view === "grid"
                          ? "h-full min-h-[200px] flex-col justify-end p-5"
                          : "items-baseline gap-3 px-5 py-3.5"
                      )}
                    >
                      <span className="shrink-0 text-[15px] font-semibold tracking-[-0.015em]">
                        New scenario
                      </span>
                      <span
                        className={cn(
                          "text-[13px] leading-relaxed text-ink-muted",
                          view === "grid" ? "mt-1 max-w-[42ch]" : "truncate"
                        )}
                      >
                        Describe an area or a situation and an AI writes one. Docker checks it
                        before you can play it.
                      </span>
                    </button>
                  </motion.li>
                )}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

function ScenarioSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only" role="status">
        Loading scenarios
      </span>
      <ul className="grid gap-4 md:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="rounded-xl border border-rule bg-sheet p-5">
            <div className="flex gap-1.5">
              <Skeleton className="h-[22px] w-20 rounded-full" />
              <Skeleton className="h-[22px] w-28 rounded-full" />
            </div>
            <Skeleton className="mt-4 h-5 w-64" />
            <SkeletonText lines={3} className="mt-3" />
            <div className="mt-5 flex items-center gap-2.5 border-t border-rule pt-4">
              <Skeleton className="size-[30px] rounded-full" />
              <Skeleton className="h-3 w-40" />
            </div>
            <Skeleton className="mt-4 h-8 w-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}
