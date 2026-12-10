"use client";

import { ChevronLeft, CircleAlert, Dices, Timer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmButton, ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Pill } from "@/components/ui/pill";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { type ApiClientError, api, SESSIONS_CHANGED_EVENT } from "@/utils/api-client";

interface ScenarioSummary {
  id: string;
  title: string;
  domain: string | null;
  difficulty: "easy" | "medium" | "hard" | null;
  track: "practice" | "assessment" | null;
  summary: string | null;
  persona: { name: string; title: string; company: string } | null;
  timers: { part1Minutes: number; part2Minutes: number } | null;
  status: { playable: boolean };
}

interface PreflightFailure {
  check: string;
  message: string;
}

export function StartSession({ scenarioId }: { scenarioId: string }) {
  const router = useRouter();
  const [scenario, setScenario] = useState<ScenarioSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unreliable, setUnreliable] = useState(false);
  const [probability, setProbability] = useState(30);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState<PreflightFailure[]>([]);
  const [unfinished, setUnfinished] = useState<{ id: string; title: string } | null>(null);

  useEffect(() => {
    api<{ scenarios: ScenarioSummary[] }>("/api/scenarios")
      .then(({ scenarios }) => {
        const found = scenarios.find((s) => s.id === scenarioId) ?? null;
        if (!found) setLoadError("Scenario not found.");
        setScenario(found);
      })
      .catch((err: Error) => setLoadError(err.message));
    api<{ current: { id: string; title: string } | null }>("/api/sessions")
      .then(({ current }) => setUnfinished(current))
      .catch(() => undefined);
  }, [scenarioId]);

  const [confirmStart, setConfirmStart] = useState(false);

  const start = async () => {
    setStarting(true);
    setError(null);
    setFailures([]);
    try {
      const { id } = await api<{ id: string }>("/api/sessions", {
        method: "POST",
        body: {
          scenarioId,
          unreliable: { enabled: unreliable, probability: probability / 100 },
        },
      });
      router.push(`/sessions/${id}`);
    } catch (err) {
      const e = err as ApiClientError;
      setError(e.message);
      setFailures((e.details?.failures as PreflightFailure[] | undefined) ?? []);
      if (e.code === "unfinished") {
        const current = await api<{ current: { id: string; title: string } | null }>(
          "/api/sessions"
        ).catch(() => null);
        setUnfinished(current?.current ?? null);
      }
      setStarting(false);
    }
  };

  const abandon = async () => {
    if (!unfinished) return;
    try {
      await api(`/api/sessions/${unfinished.id}/transition`, {
        method: "POST",
        body: { action: "abandon" },
      });
      toast.success("Session abandoned", {
        description: "It's still graded, and you'll find it in History.",
      });
      setUnfinished(null);
      setError(null);
      window.dispatchEvent(new Event(SESSIONS_CHANGED_EVENT));
    } catch (err) {
      toast.error("Couldn't abandon the session", { description: (err as Error).message });
    }
  };

  if (loadError) {
    return (
      <main className="mx-auto max-w-[1120px] px-8 pt-8">
        <p className="text-[13px] text-ink-faint">
          <Link href="/" className="transition-colors hover:text-ink">
            Practice
          </Link>
        </p>
        <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.015em]">
          Can't open this scenario
        </h1>
        <p className="mt-2 text-[15px] text-ink-muted">{loadError}</p>
      </main>
    );
  }
  if (!scenario) {
    return (
      <main className="mx-auto max-w-[1120px] px-8 pt-8" aria-busy="true">
        <span className="sr-only" role="status">
          Loading
        </span>
        <Skeleton className="h-3 w-16" />
        <Skeleton className="mt-2.5 h-8 w-96" />
        <SkeletonText lines={2} className="mt-4" />
        <Skeleton className="mt-12 h-4 w-14" />
        <Skeleton className="mt-4 h-[66px] w-full" />
        <Skeleton className="mt-2 h-[66px] w-full" />
      </main>
    );
  }

  const part1 = scenario.timers?.part1Minutes ?? 15;
  const part2 = scenario.timers?.part2Minutes ?? 30;

  return (
    <main className="mx-auto max-w-[1120px] px-8 pt-8 pb-24">
      <Link
        href="/"
        className="inline-flex items-center gap-1 text-[13px] text-ink-faint transition-colors hover:text-ink"
      >
        <ChevronLeft className="size-3.5" />
        Home
      </Link>

      <div className="mt-4 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.03em] text-balance">
            Set up your session
          </h1>
          <p className="mt-1.5 text-[14.5px] text-ink-muted">
            Every session runs like the real test. You can't change these once it starts.
          </p>

          {unfinished && (
            <div
              role="alert"
              className="mt-6 flex animate-rise-in items-center gap-4 rounded-xl border border-flag/30 bg-flag-soft px-4 py-3 text-[14px]"
            >
              <CircleAlert className="size-4 shrink-0 text-flag" strokeWidth={2} />
              <p className="flex-1">
                <span className="font-medium">{unfinished.title}</span> is still in progress. Only
                one session can be open at a time.
              </p>
              <Button onClick={() => router.push(`/sessions/${unfinished.id}`)}>Resume it</Button>
              <ConfirmButton
                label="Abandon it"
                variant="quiet"
                tone="danger"
                title="Abandon the unfinished session?"
                description="It stops where it is and is graded as it stands, marked abandoned in History."
                confirmLabel="Abandon session"
                cancelLabel="Keep it"
                onConfirm={abandon}
              />
            </div>
          )}

          <section
            aria-labelledby="timers-heading"
            className="mt-8 rounded-xl border border-rule bg-sheet p-5 shadow-card"
          >
            <h2 id="timers-heading" className="flex items-center gap-2 text-[14px] font-semibold">
              <Timer className="size-4 text-ink-faint" strokeWidth={1.8} />
              Timers
            </h2>
            <dl className="mt-4 flex flex-wrap gap-8 text-[14px]">
              <div className="flex items-baseline gap-2">
                <dt className="text-ink-muted">Part 1</dt>
                <dd className="font-mono">{part1} min</dd>
              </div>
              <div className="flex items-baseline gap-2">
                <dt className="text-ink-muted">Part 2</dt>
                <dd className="font-mono">{part2} min</dd>
              </div>
            </dl>
            <p className="mt-4 border-t border-rule pt-4 text-[13px] leading-relaxed text-ink-muted">
              Set by the scenario. There's no pausing, and Part 2 starts by itself two minutes after
              Part 1 ends.
            </p>
          </section>

          <fieldset className="mt-4 rounded-xl border border-rule bg-sheet p-5 shadow-card">
            <legend className="sr-only">Data assistant</legend>
            <div className="flex items-start justify-between gap-6">
              <span className="text-[14px]">
                <span className="flex items-center gap-2 font-semibold">
                  <Dices className="size-4 text-ink-faint" strokeWidth={1.8} />
                  Unreliable assistant
                </span>
                <span className="mt-1 block text-[13px] leading-relaxed text-ink-muted">
                  Like a real AI tool, it sometimes returns a subtly wrong count, from a sloppy but
                  plausible method. You won't be told when. The report shows which errors you
                  caught.
                </span>
              </span>
              <Switch checked={unreliable} onChange={setUnreliable} label="Unreliable assistant" />
            </div>
            {unreliable && (
              <label className="mt-4 flex animate-fade-in items-center gap-3 border-t border-rule pt-4 text-[13.5px]">
                <span className="text-ink-muted">Chance per eligible answer</span>
                <input
                  type="range"
                  min={10}
                  max={80}
                  step={10}
                  value={probability}
                  onChange={(e) => setProbability(Number(e.target.value))}
                  className="w-48 accent-[var(--ledger)]"
                />
                <span className="w-10 font-mono tabular-nums">{probability}%</span>
              </label>
            )}
          </fieldset>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Button
              variant="primary"
              className="h-10 px-5 text-[14.5px]"
              onClick={() => setConfirmStart(true)}
              busy={starting}
              busyLabel="Checking Docker and your AI roles…"
              disabled={!scenario.status.playable || unfinished !== null}
            >
              Start session
            </Button>
            <ConfirmDialog
              open={confirmStart}
              onClose={() => setConfirmStart(false)}
              onConfirm={() => {
                void start();
              }}
              title="Start the clock?"
              description={`Part 1's ${part1}-minute timer starts as soon as the session opens.`}
              confirmLabel="Start the timer"
              cancelLabel="Not yet"
            >
              <ul className="grid gap-1.5 text-ink-muted">
                <li>
                  <span className="text-ink">Part 1, {part1} min:</span> read the brief, ask the
                  client, profile the data, write a plan and a note.
                </li>
                <li>
                  <span className="text-ink">Part 2, {part2} min:</span> build the tool with the
                  coach. It starts by itself 2 minutes after Part 1.
                </li>
                <li>No pausing once it starts.</li>
              </ul>
            </ConfirmDialog>
            {!scenario.status.playable && (
              <p className="text-[13px] text-flag">
                This scenario can't be played until it passes validation.
              </p>
            )}
          </div>
          {error && !unfinished && (
            <div
              role="alert"
              className="mt-4 animate-rise-in rounded-xl border border-stop/25 bg-stop-soft px-4 py-3 text-[14px] text-stop"
            >
              {failures.length === 0 ? (
                <p>{error}</p>
              ) : (
                <ul className="grid gap-1">
                  {failures.map((f) => (
                    <li key={f.check}>
                      <span className="font-medium">{f.check}:</span> {f.message}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2">
                <Link href="/settings" className="underline underline-offset-2">
                  Open Settings
                </Link>
              </p>
            </div>
          )}
        </div>

        <aside className="rounded-xl border border-rule bg-sheet p-6 shadow-card lg:sticky lg:top-8">
          <div className="flex flex-wrap gap-1.5">
            {scenario.track === "practice" && <Pill>Practice</Pill>}
            {scenario.difficulty && (
              <Pill
                tone={
                  scenario.difficulty === "hard"
                    ? "flag"
                    : scenario.difficulty === "easy"
                      ? "ledger"
                      : "neutral"
                }
              >
                <span className="capitalize">{scenario.difficulty}</span>
              </Pill>
            )}
            {scenario.domain && <Pill>{scenario.domain}</Pill>}
          </div>
          <h2 className="mt-3 text-[19px] leading-snug font-semibold tracking-[-0.02em] text-pretty">
            {scenario.title}
          </h2>
          {scenario.summary && (
            <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">{scenario.summary}</p>
          )}
          {scenario.persona && (
            <div className="mt-5 flex items-center gap-3 rounded-lg border border-rule bg-sheet/80 p-3">
              <Avatar name={scenario.persona.name} size={36} />
              <span className="min-w-0 text-[13px] leading-tight">
                <span className="block text-[11px] text-ink-faint">Your client</span>
                <span className="mt-0.5 block font-medium">{scenario.persona.name}</span>
                <span className="block truncate text-ink-muted">
                  {scenario.persona.title}, {scenario.persona.company}
                </span>
              </span>
            </div>
          )}
          <ol className="mt-5 grid gap-3 text-[13px]">
            <li className="flex gap-3">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-ledger-soft font-mono text-[11px] text-ledger">
                1
              </span>
              <span>
                <span className="font-medium">Understand the problem</span>
                <span className="ml-2 font-mono text-[12px] whitespace-nowrap text-ink-faint">
                  {part1} min
                </span>
                <span className="block text-ink-muted">
                  Read the data, ask the client, profile it with the assistant, then write a plan
                  and a note.
                </span>
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-ledger-soft font-mono text-[11px] text-ledger">
                2
              </span>
              <span>
                <span className="font-medium">Build the tool</span>
                <span className="ml-2 font-mono text-[12px] whitespace-nowrap text-ink-faint">
                  {part2} min
                </span>
                <span className="block text-ink-muted">
                  Fill in one FastMCP tool with a coach, scored on hidden tests.
                </span>
              </span>
            </li>
          </ol>
        </aside>
      </div>
    </main>
  );
}
