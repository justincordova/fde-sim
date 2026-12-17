"use client";

import { LayoutGrid, List, MoreHorizontal } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button, buttonClass } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { PopoverPanel } from "@/components/ui/select";
import { Shimmer } from "@/components/ui/shimmer";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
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

function ViewToggle({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  const options = [
    { id: "grid" as const, label: "Grid view", Icon: LayoutGrid },
    { id: "list" as const, label: "List view", Icon: List },
  ];
  return (
    <fieldset className="m-0 flex h-9 min-w-0 items-center rounded-md border border-rule bg-sheet p-0.5">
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
              "relative flex h-full w-8 items-center justify-center rounded-[4px] transition-[color,transform] duration-150 active:scale-[0.94]",
              active ? "text-ink" : "text-ink-faint hover:text-ink"
            )}
          >
            {active && (
              <motion.span
                layoutId="scenario-view"
                aria-hidden="true"
                className="absolute inset-0 rounded-[4px] bg-ink/[0.07]"
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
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

interface MenuItem {
  label: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  onSelect: () => void;
}

/** A quiet `⋯` button that opens a small menu of secondary actions. */
const enabledMenuItems = (menu: HTMLElement | null) =>
  Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);

function OverflowMenu({ label, items, busy }: { label: string; items: MenuItem[]; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    enabledMenuItems(menuRef.current)[0]?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const all = enabledMenuItems(menuRef.current);
    if (all.length === 0) return;
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    if (e.key === "ArrowDown") next = (at + 1) % all.length;
    else if (e.key === "ArrowUp") next = (at - 1 + all.length) % all.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = all.length - 1;
    else if (e.key === "Tab") setOpen(false);
    if (next === null) return;
    e.preventDefault();
    all[next]?.focus();
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-busy={busy || undefined}
        disabled={busy || items.every((item) => item.disabled)}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (open || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
          e.preventDefault();
          setOpen(true);
        }}
        className={buttonClass("quiet", "w-8 px-0")}
      >
        {busy ? <Spinner /> : <MoreHorizontal className="size-4" strokeWidth={1.8} />}
      </button>
      <PopoverPanel open={open} align="end" className="w-max min-w-40">
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className="grid p-1"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              aria-label={item.ariaLabel}
              title={item.title}
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
                item.onSelect();
              }}
              className="rounded-md px-2.5 py-1.5 text-left text-[13.5px] whitespace-nowrap text-ink hover:bg-ink/[0.05] focus-visible:bg-ink/[0.05] disabled:text-ink-faint disabled:hover:bg-transparent"
            >
              {item.label}
            </button>
          ))}
        </div>{" "}
      </PopoverPanel>
    </div>
  );
}

/** 40 ms apart, capped so a long list doesn't keep the last rows waiting. */
const enterStyle = (index: number | null) =>
  index === null ? undefined : { animationDelay: `${Math.min(index, 10) * 40}ms` };

function ScenarioRow({
  item,
  validating,
  onRevalidate,
  onVerify,
  view,
  fresh = false,
  enterIndex = null,
}: {
  item: ScenarioItem;
  view: View;
  /** Set right after a grid/list switch: the row rises in, staggered by its position. */
  enterIndex?: number | null;
  /** Just arrived (a scenario generated while this page was open): it enters and flashes once. */
  fresh?: boolean;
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

  const meta = (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-muted">
      {item.difficulty && <span className="capitalize">{item.difficulty}</span>}
      {item.domain && <span>{item.domain}</span>}
      {item.timers && (
        <span className="tabular-nums" title="Default timers: Part 1 + Part 2">
          {item.timers.part1Minutes} + {item.timers.part2Minutes} min
        </span>
      )}
      {item.status.local && <Pill>Local</Pill>}
    </span>
  );
  const statusPill = (
    <Pill tone={tone} dot>
      {busyStatus ? <Shimmer className="text-[11.5px]">{text}</Shimmer> : text}
    </Pill>
  );
  const notices = (
    <>
      {errors.length > 0 && !validating && (
        <details className="disclosure mt-4 rounded-md bg-stop-soft px-3.5 py-2.5 text-[13px] text-stop">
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
      <Avatar name={item.persona.name} size={28} />
      <span className="min-w-0 text-[13px] leading-tight">
        <span className="block truncate font-medium text-ink">{item.persona.name}</span>
        <span className="block truncate text-ink-muted">
          {item.persona.title}, {item.persona.company}
        </span>
      </span>
    </span>
  );
  const menuItems: MenuItem[] = [
    {
      label: "Re-validate",
      ariaLabel: `Re-validate ${item.title}`,
      title: "Run validation again",
      disabled: validating || item.status.generating || busy !== null,
      onSelect: () => void run("revalidate", onRevalidate)(),
    },
  ];
  const actions = (
    <>
      {canVerify && (
        <Button
          busy={busy === "verify"}
          disabled={busy !== null}
          onClick={() => void run("verify", onVerify)()}
        >
          Mark verified
        </Button>
      )}
      <OverflowMenu
        label={`More actions for ${item.title}`}
        items={menuItems}
        busy={busy === "revalidate"}
      />
      {item.status.playable && !validating && (
        <Link
          href={`/scenarios/${item.id}`}
          aria-label={`Start ${item.title}`}
          className={buttonClass("primary")}
        >
          Start
        </Link>
      )}
    </>
  );

  if (view === "grid") {
    return (
      <li
        className={cn(
          "relative flex min-w-0 flex-col p-5",
          enterIndex !== null && "animate-rise-in",
          fresh &&
            "animate-[rise-in_240ms_var(--ease-out)_backwards,arrived_1600ms_var(--ease-out)]"
        )}
        style={enterStyle(enterIndex)}
      >
        <div className="flex items-start gap-3">
          {meta}
          <span className="flex-1" />
          {statusPill}
        </div>
        <h4 className="mt-3 text-[16.5px] leading-snug font-semibold tracking-[-0.02em] text-pretty">
          {item.title}
        </h4>
        {item.summary && (
          <p className="mt-1.5 line-clamp-3 text-[14px] leading-relaxed text-ink-muted">
            {item.summary}
          </p>
        )}
        {notices}
        <div className="flex-1" />
        <div className="mt-5 flex items-center gap-2">
          <span className="min-w-0 flex-1">{persona}</span>
          {actions}
        </div>
      </li>
    );
  }
  return (
    <li
      className={cn(
        "relative min-w-0 py-4",
        enterIndex !== null && "animate-rise-in",
        fresh && "animate-[rise-in_240ms_var(--ease-out)_backwards,arrived_1600ms_var(--ease-out)]"
      )}
      style={enterStyle(enterIndex)}
    >
      <div className="flex items-center gap-5">
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-[15px] leading-snug font-semibold tracking-[-0.015em]">
            {item.title}
          </h4>
          <div className="mt-1 flex min-w-0 items-center gap-3">
            <span className="shrink-0">{meta}</span>
            {item.summary && (
              <p className="hidden min-w-0 truncate text-[13px] text-ink-muted md:block">
                {item.summary}
              </p>
            )}
          </div>
        </div>
        <span className="hidden w-[220px] shrink-0 lg:block">{persona}</span>
        <span className="shrink-0">{statusPill}</span>
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      </div>
      {notices}
    </li>
  );
}

const REVIEW_CHECKLIST = [
  "The brief reads like a real client, and the task fits in 15 + 30 minutes.",
  "Each hidden fact is something the client would plausibly know but leave out, and its reveal condition needs a specific question.",
  "solution.py and solution_tool.py apply exactly the rules in the hidden facts, and nothing the consultant couldn't learn.",
  "The data in data/*.csv looks realistic, and its mess matches what the brief warns about.",
  "The tool's docstring matches what the brief asks for, its test cases cover each hidden fact, and the answer key's numbers look right.",
];

function ReviewChecklist({ id }: { id: string }) {
  return (
    <details className="disclosure mt-4 rounded-md border border-flag/30 bg-flag-soft/60 px-3.5 py-2.5 text-[13px]">
      <summary className="font-medium text-flag">Review before you trust it</summary>
      <p className="mt-2 text-ink-muted">
        This scenario wasn't written or checked by a person yet. Open{" "}
        <code className="font-mono">scenarios/{id}/</code> and check:
      </p>
      <ul className="mt-2 grid list-disc gap-1.5 pl-5 marker:text-ink-muted">
        {REVIEW_CHECKLIST.map((item) => (
          <li key={item}>{item}</li>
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
  const known = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (safeStorage.get(VIEW_KEY) === "list") setView("list");
  }, []);

  const [switched, setSwitched] = useState(false);
  const changeView = (next: View) => {
    if (next === view) return;
    setSwitched(true);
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

  // Scenarios that appear after the first load (a generated one) get a one-off entrance.
  useEffect(() => {
    if (!data) return;
    const ids = data.scenarios.map((s) => s.id);
    if (known.current === null) {
      known.current = new Set(ids);
      return;
    }
    const added = ids.filter((id) => !known.current?.has(id));
    if (added.length === 0) return;
    for (const id of added) known.current.add(id);
    setFresh(new Set(added));
    const timer = setTimeout(() => setFresh(new Set()), 2000);
    return () => clearTimeout(timer);
  }, [data]);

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

  const listClass =
    view === "grid"
      ? "grid border-t border-rule md:grid-cols-2 [&>li]:border-b [&>li]:border-rule md:[&>li:nth-child(odd)]:border-r md:[&>li:last-child:nth-child(odd)]:col-span-2 md:[&>li:last-child:nth-child(odd)]:border-r-0"
      : "divide-y divide-rule border-y border-rule";

  return (
    <section aria-labelledby="scenarios-heading" className="mt-12 border-t border-rule-strong">
      <div className="flex items-center justify-between gap-4 py-3">
        <div>
          <h2 id="scenarios-heading" className="text-[15px] font-semibold tracking-[-0.015em]">
            Scenarios
          </h2>
          <p className="mt-0.5 text-[13px] text-ink-muted tabular-nums">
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
          className="mb-4 flex animate-fade-in items-center justify-between gap-6 rounded-md border border-stop/25 bg-stop-soft px-4 py-3 text-[14px] text-stop"
        >
          <p>Couldn't load scenarios: {error}</p>
          <Button onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {data?.validation.infraError && (
        <p
          role="alert"
          className="mb-4 animate-fade-in rounded-md border border-flag/25 bg-flag-soft px-4 py-3 text-[14px] text-flag"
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
        <p className="py-2 text-[14px] text-ink-muted">
          No scenarios yet. Generate one, or add a folder under{" "}
          <code className="font-mono">scenarios/</code>.
        </p>
      )}
      {data && data.scenarios.length > 0 && (
        <div className="mt-3 grid gap-10">
          {groups.map((group) => (
            <section key={group.id} aria-labelledby={`track-${group.id}`}>
              <div className="mb-3">
                <h3
                  id={`track-${group.id}`}
                  className="text-[14px] font-semibold tracking-[-0.01em]"
                >
                  {group.title}
                </h3>
                <p className="mt-0.5 text-[13px] text-ink-muted">{group.description}</p>
              </div>
              <ul key={view} className={listClass}>
                {group.items.map((item, index) => (
                  <ScenarioRow
                    key={item.id}
                    item={item}
                    view={view}
                    enterIndex={switched && !fresh.has(item.id) ? index : null}
                    fresh={fresh.has(item.id)}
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
                  <li
                    className={cn("min-w-0", switched && "animate-rise-in")}
                    style={enterStyle(switched ? group.items.length : null)}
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
                        "group/new flex w-full text-left",
                        view === "grid"
                          ? "h-full min-h-[180px] flex-col justify-end p-5 transition-colors duration-150 hover:bg-sheet"
                          : "items-baseline gap-3 py-3.5"
                      )}
                    >
                      <span className="shrink-0 text-[15px] font-semibold tracking-[-0.015em] group-hover/new:underline group-hover/new:underline-offset-4">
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
                  </li>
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
    <div aria-busy="true" className="mt-3">
      <span className="sr-only" role="status">
        Loading scenarios
      </span>
      <Skeleton className="mb-3 h-4 w-28" />
      <ul className="grid border-t border-rule md:grid-cols-2 [&>li]:border-b [&>li]:border-rule md:[&>li:nth-child(odd)]:border-r">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="p-5">
            <div className="flex items-center gap-3">
              <Skeleton className="h-3.5 w-14" />
              <Skeleton className="h-3.5 w-24" />
              <span className="flex-1" />
              <Skeleton className="h-[22px] w-20 rounded-full" />
            </div>
            <Skeleton className="mt-3.5 h-5 w-64" />
            <SkeletonText lines={3} className="mt-3" />
            <div className="mt-5 flex items-center gap-2.5">
              <Skeleton className="size-7 rounded-full" />
              <Skeleton className="h-3 w-40" />
              <span className="flex-1" />
              <Skeleton className="h-8 w-16" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
