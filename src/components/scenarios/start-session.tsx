"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { type ApiClientError, api } from "@/utils/api-client";
import { cn } from "@/utils/cn";

interface ScenarioSummary {
  id: string;
  title: string;
  summary: string | null;
  persona: { name: string; title: string; company: string } | null;
  timers: { part1Minutes: number; part2Minutes: number } | null;
  status: { playable: boolean };
}

interface PreflightFailure {
  check: string;
  message: string;
}

function Choice({
  selected,
  title,
  detail,
  onSelect,
}: {
  selected: boolean;
  title: string;
  detail: string;
  onSelect: () => void;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer gap-3 rounded-md border px-4 py-3 transition-[border-color,background-color,box-shadow] duration-150 has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-sheet),0_0_0_4px_var(--color-ledger)]",
        selected
          ? "border-ledger bg-ledger-soft/50"
          : "border-rule-strong bg-sheet hover:border-ink-faint"
      )}
    >
      <input
        type="radio"
        name="mode"
        checked={selected}
        onChange={onSelect}
        className="mt-1 accent-[var(--color-ledger)]"
      />
      <span>
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="block text-[13px] leading-relaxed text-ink-muted">{detail}</span>
      </span>
    </label>
  );
}

function MinutesInput({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  disabled: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-[14px]">
      <span className="w-14 text-ink-muted">{label}</span>
      <input
        type="number"
        min={1}
        max={240}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Math.max(1, Math.min(240, Number(e.target.value) || 1)))}
        className="field w-20 px-2 py-1 font-mono text-[14px]"
      />
      <span className="text-ink-muted">minutes</span>
    </label>
  );
}

export function StartSession({ scenarioId }: { scenarioId: string }) {
  const router = useRouter();
  const [scenario, setScenario] = useState<ScenarioSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<"exam" | "practice">("exam");
  const [timersOn, setTimersOn] = useState(true);
  const [part1, setPart1] = useState(15);
  const [part2, setPart2] = useState(30);
  const [ignoreAiWait, setIgnoreAiWait] = useState(false);
  const [unreliable, setUnreliable] = useState(false);
  const [probability, setProbability] = useState(30);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState<PreflightFailure[]>([]);
  const [unfinished, setUnfinished] = useState<string | null>(null);

  useEffect(() => {
    api<{ scenarios: ScenarioSummary[] }>("/api/scenarios")
      .then(({ scenarios }) => {
        const found = scenarios.find((s) => s.id === scenarioId) ?? null;
        if (!found) setLoadError("Scenario not found.");
        setScenario(found);
        if (found?.timers) {
          setPart1(found.timers.part1Minutes);
          setPart2(found.timers.part2Minutes);
        }
      })
      .catch((err: Error) => setLoadError(err.message));
    api<{ current: { id: string } | null }>("/api/sessions")
      .then(({ current }) => setUnfinished(current?.id ?? null))
      .catch(() => undefined);
  }, [scenarioId]);

  const timersEnabled = mode === "exam" || timersOn;

  const start = async () => {
    setStarting(true);
    setError(null);
    setFailures([]);
    try {
      const { id } = await api<{ id: string }>("/api/sessions", {
        method: "POST",
        body: {
          scenarioId,
          mode,
          timers: { enabled: timersEnabled, part1Minutes: part1, part2Minutes: part2 },
          ignoreAiWait: mode === "practice" && timersEnabled && ignoreAiWait,
          unreliable: { enabled: unreliable, probability: probability / 100 },
        },
      });
      router.push(`/sessions/${id}`);
    } catch (err) {
      const e = err as ApiClientError;
      setError(e.message);
      setFailures((e.details?.failures as PreflightFailure[] | undefined) ?? []);
      if (e.code === "unfinished") {
        const current = await api<{ current: { id: string } | null }>("/api/sessions").catch(
          () => null
        );
        setUnfinished(current?.current?.id ?? null);
      }
      setStarting(false);
    }
  };

  const abandon = async () => {
    if (!unfinished) return;
    try {
      await api(`/api/sessions/${unfinished}/transition`, {
        method: "POST",
        body: { action: "abandon" },
      });
      toast.success("Session abandoned", {
        description: "It's still graded, and you'll find it in History.",
      });
      setUnfinished(null);
      setError(null);
    } catch (err) {
      toast.error("Couldn't abandon the session", { description: (err as Error).message });
    }
  };

  if (loadError) {
    return (
      <main className="mx-auto max-w-[760px] px-8 pt-12">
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
      <main className="mx-auto max-w-[760px] px-8 pt-12" aria-busy="true">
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

  return (
    <main className="mx-auto max-w-[760px] px-8 pt-12 pb-24">
      <p className="text-[13px] text-ink-faint">
        <Link href="/" className="transition-colors hover:text-ink">
          Practice
        </Link>
      </p>
      <h1 className="mt-1 text-[28px] font-semibold tracking-[-0.02em] text-pretty">
        {scenario.title}
      </h1>
      {scenario.summary && (
        <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">{scenario.summary}</p>
      )}
      {scenario.persona && (
        <p className="mt-2 text-[14px]">
          Your client: {scenario.persona.name}, {scenario.persona.title}, {scenario.persona.company}
        </p>
      )}

      {unfinished && (
        <div
          role="alert"
          className="mt-8 animate-fade-in rounded-md border border-flag/30 bg-flag-soft px-4 py-3 text-[14px]"
        >
          <p>You have an unfinished session. Only one can be open at a time.</p>
          <div className="mt-2 flex gap-2">
            <Button onClick={() => router.push(`/sessions/${unfinished}`)}>Resume it</Button>
            <Button variant="quiet" onClick={() => void abandon()}>
              Abandon it
            </Button>
          </div>
        </div>
      )}

      <fieldset className="mt-10">
        <legend className="mb-3 text-[15px] font-semibold">Mode</legend>
        <div className="grid gap-2">
          <Choice
            selected={mode === "exam"}
            title="Exam"
            detail="Like the real test: timers on, no pausing, steps only move forward, Part 2 starts two minutes after Part 1."
            onSelect={() => setMode("exam")}
          />
          <Choice
            selected={mode === "practice"}
            title="Practice"
            detail="Pause when you need to, revisit earlier steps, and change or turn off the timers."
            onSelect={() => setMode("practice")}
          />
        </div>
      </fieldset>

      <fieldset className="mt-8">
        <legend className="mb-3 text-[15px] font-semibold">Timers</legend>
        {mode === "practice" && (
          <label className="mb-3 flex items-center gap-2 text-[14px]">
            <input
              type="checkbox"
              checked={timersOn}
              onChange={(e) => setTimersOn(e.target.checked)}
              className="accent-[var(--color-ledger)]"
            />
            Use timers
          </label>
        )}
        <div className="flex gap-8">
          <MinutesInput
            label="Part 1"
            value={part1}
            onChange={setPart1}
            disabled={!timersEnabled}
          />
          <MinutesInput
            label="Part 2"
            value={part2}
            onChange={setPart2}
            disabled={!timersEnabled}
          />
        </div>
        {mode === "practice" && timersEnabled && (
          <label className="mt-3 flex animate-fade-in items-start gap-2 text-[14px]">
            <input
              type="checkbox"
              checked={ignoreAiWait}
              onChange={(e) => setIgnoreAiWait(e.target.checked)}
              className="mt-1 accent-[var(--color-ledger)]"
            />
            <span>
              Don't count AI waits
              <span className="block text-[13px] text-ink-muted">
                Waiting for an AI reply beyond 3 seconds moves the deadline later. The session
                records that you used this.
              </span>
            </span>
          </label>
        )}
      </fieldset>

      <fieldset className="mt-8">
        <legend className="mb-3 text-[15px] font-semibold">Data assistant</legend>
        <label className="flex items-start gap-2 text-[14px]">
          <input
            type="checkbox"
            checked={unreliable}
            onChange={(e) => setUnreliable(e.target.checked)}
            className="mt-1 accent-[var(--color-ledger)]"
          />
          <span>
            Unreliable assistant
            <span className="block text-[13px] leading-relaxed text-ink-muted">
              Like a real AI tool, it sometimes returns a subtly wrong count, from a sloppy but
              plausible method. You won't be told when. The report shows which errors you caught.
            </span>
          </span>
        </label>
        {unreliable && (
          <label className="mt-3 ml-6 flex animate-fade-in items-center gap-3 text-[14px]">
            <span className="text-ink-muted">Chance per eligible answer</span>
            <input
              type="range"
              min={10}
              max={80}
              step={10}
              value={probability}
              onChange={(e) => setProbability(Number(e.target.value))}
              className="w-40 accent-[var(--color-ledger)]"
            />
            <span className="w-10 font-mono">{probability}%</span>
          </label>
        )}
      </fieldset>

      <div className="mt-10 border-t border-rule pt-6">
        <Button
          variant="primary"
          onClick={() => void start()}
          busy={starting}
          busyLabel="Checking Docker and your AI roles…"
          disabled={!scenario.status.playable}
        >
          Start session
        </Button>
        {!scenario.status.playable && (
          <p className="mt-2 text-[13px] text-flag">
            This scenario can't be played until it passes validation.
          </p>
        )}
        {error && !unfinished && (
          <div
            role="alert"
            className="mt-4 animate-rise-in rounded-md bg-stop-soft px-4 py-3 text-[14px] text-stop"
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
    </main>
  );
}
