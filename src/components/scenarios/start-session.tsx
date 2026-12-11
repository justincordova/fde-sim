"use client";

import { ChevronLeft, CircleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmButton, ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Card } from "@/components/ui/page-header";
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
        <div className="mt-8 border-t border-rule-strong pt-3">
          <Skeleton className="h-4 w-14" />
          <Skeleton className="mt-4 h-4 w-full" />
          <Skeleton className="mt-4 h-4 w-full" />
        </div>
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
              className="mt-6 flex animate-rise-in items-center gap-4 rounded-md border border-flag/30 bg-flag-soft px-4 py-3 text-[14px]"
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

          <Card title="Timers" id="timers-heading" className="mt-8">
            <dl className="divide-y divide-rule border-y border-rule text-[14px]">
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt>Part 1</dt>
                <dd className="tabular-nums">{part1} min</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt>Part 2</dt>
                <dd className="tabular-nums">{part2} min</dd>
              </div>
            </dl>
            <p className="mt-3 text-[13px] leading-relaxed text-ink-muted">
              Set by the scenario. There's no pausing, and Part 2 starts by itself two minutes after
              Part 1 ends.
            </p>
          </Card>

          <fieldset className="m-0 mt-6 min-w-0 border-0 border-t border-rule-strong p-0 pt-3 pb-4">
            <legend className="sr-only">Data assistant</legend>
            <div className="flex items-start justify-between gap-6">
              <span className="text-[14px]">
                <span className="block text-[15px] font-semibold tracking-[-0.015em]">
                  Unreliable assistant
                </span>
                <span className="mt-1 block max-w-[64ch] text-[13px] leading-relaxed text-ink-muted">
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
                <span className="w-10 tabular-nums">{probability}%</span>
              </label>
            )}
          </fieldset>

          <div className="mt-6 flex flex-wrap items-center gap-4">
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
              className="mt-4 animate-rise-in rounded-md border border-stop/25 bg-stop-soft px-4 py-3 text-[14px] text-stop"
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

        <aside className="border-t border-rule-strong pt-4 lg:sticky lg:top-8">
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-ink-muted">
            {scenario.track === "practice" && <span>Practice</span>}
            {scenario.difficulty && <span className="capitalize">{scenario.difficulty}</span>}
            {scenario.domain && <span>{scenario.domain}</span>}
          </p>
          <h2 className="mt-2 text-[19px] leading-snug font-semibold tracking-[-0.02em] text-pretty">
            {scenario.title}
          </h2>
          {scenario.summary && (
            <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">{scenario.summary}</p>
          )}
          {scenario.persona && (
            <div className="mt-5 flex items-center gap-3 border-y border-rule py-3">
              <Avatar name={scenario.persona.name} size={36} />
              <span className="min-w-0 text-[13px] leading-tight">
                <span className="block text-ink-muted">Your client</span>
                <span className="mt-0.5 block font-medium">{scenario.persona.name}</span>
                <span className="block truncate text-ink-muted">
                  {scenario.persona.title}, {scenario.persona.company}
                </span>
              </span>
            </div>
          )}
          <ol className="mt-5 grid gap-3 text-[13px]">
            <li className="flex gap-2.5">
              <span className="w-4 shrink-0 text-ink-muted tabular-nums">1.</span>
              <span>
                <span className="font-medium">Understand the problem</span>
                <span className="block text-ink-muted">
                  Read the data, ask the client, profile it with the assistant, then write a plan
                  and a note.
                </span>
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="w-4 shrink-0 text-ink-muted tabular-nums">2.</span>
              <span>
                <span className="font-medium">Build the tool</span>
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
