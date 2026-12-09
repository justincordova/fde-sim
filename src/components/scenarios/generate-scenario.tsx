"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { type Status, StatusMark } from "@/components/ui/status-mark";
import type { GeneratorJob, GeneratorStage } from "@/lib/scenarios/generator";
import { api } from "@/utils/api-client";

const POLL_MS = 2000;

const STEPS: Array<{ stage: GeneratorStage; label: string }> = [
  { stage: "writing", label: "Writing the brief, data generator and reference solution" },
  { stage: "validating", label: "Validating in Docker: determinism, answer key, hidden facts" },
  { stage: "repairing", label: "Fixing the problems validation found" },
  { stage: "revalidating", label: "Validating again" },
];
const ORDER: GeneratorStage[] = STEPS.map((s) => s.stage);

const running = (job: GeneratorJob | null) => job?.status === "running";

/** Repair steps appear only once a repair started. Null means "don't show this step". */
function stepStatus(step: GeneratorStage, job: GeneratorJob): Status | null {
  const index = ORDER.indexOf(step);
  const reached = ORDER.indexOf(job.stage);
  if (index > reached) return null;
  if (index < reached) return "ok";
  if (job.status === "running") return "pending";
  return job.status === "failed" ? "fail" : "ok";
}

function Progress({ job }: { job: GeneratorJob }) {
  return (
    <div className="mt-4 grid gap-2 text-[14px]" aria-live="polite">
      <ol className="grid gap-1.5">
        {STEPS.map(({ stage, label }) => {
          const status = stepStatus(stage, job);
          if (status === null) return null;
          return (
            <li key={stage} className="flex items-center gap-2">
              <StatusMark status={status} />
              <span className={status === "pending" ? "" : "text-ink-muted"}>{label}</span>
            </li>
          );
        })}
      </ol>
      {job.status === "done" && job.result === "passed" && (
        <p className="text-ledger">
          {job.scenarioId} passed validation. It's playable now, marked unverified until you review
          it below.
        </p>
      )}
      {job.status === "done" && job.result === "failed" && (
        <p className="text-stop">
          {job.scenarioId} still failed validation after one repair. Its problems are listed below;
          fix the files by hand and use Re-validate.
        </p>
      )}
      {job.status === "failed" && <p className="text-stop">{job.error}</p>}
      {running(job) && (
        <p className="text-[13px] text-ink-faint">
          With a subscription CLI this usually takes a few minutes.
        </p>
      )}
    </div>
  );
}

export function GenerateScenario({ onChanged }: { onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [job, setJob] = useState<GeneratorJob | null>(null);
  const [domain, setDomain] = useState("");
  const [difficulty, setDifficulty] = useState<"" | "easy" | "medium" | "hard">("");
  const [theme, setTheme] = useState("");
  const [error, setError] = useState<string | null>(null);
  const lastStage = useRef<string | null>(null);

  const poll = useCallback(async () => {
    try {
      const { job: next } = await api<{ job: GeneratorJob | null }>("/api/scenarios/generate");
      setJob(next);
      const marker = next ? `${next.stage}:${next.status}` : null;
      if (next && marker !== lastStage.current) {
        lastStage.current = marker;
        onChanged();
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }, [onChanged]);

  useEffect(() => {
    void poll();
  }, [poll]);

  const isRunning = running(job);
  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(timer);
  }, [isRunning, poll]);

  useEffect(() => {
    if (isRunning) setOpen(true);
  }, [isRunning]);

  const start = async () => {
    setError(null);
    try {
      const { job: started } = await api<{ job: GeneratorJob }>("/api/scenarios/generate", {
        method: "POST",
        body: { domain: domain || null, difficulty: difficulty || null, theme: theme || null },
      });
      lastStage.current = `${started.stage}:${started.status}`;
      setJob(started);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="mb-8 rounded-md border border-rule bg-sheet">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-5 py-3 text-left"
      >
        <span>
          <span className="text-[15px] font-semibold">Generate a scenario</span>
          <span className="ml-3 text-[13px] text-ink-muted">
            {isRunning ? "Working…" : "An AI writes a new one, then it's validated in Docker"}
          </span>
        </span>
        <span aria-hidden="true" className="text-ink-faint">
          {open ? "−" : "+"}
        </span>
      </button>
      {open && (
        <div className="border-t border-rule px-5 pt-4 pb-5">
          <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
            <label className="grid gap-1 text-[13px]">
              <span className="text-ink-muted">Area (optional)</span>
              <input
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                maxLength={60}
                disabled={isRunning}
                placeholder="e.g. Payroll, Inventory, Expense reports"
                className="rounded-md border border-rule-strong bg-sheet px-2.5 py-1.5 text-[14px]"
              />
            </label>
            <label className="grid gap-1 text-[13px]">
              <span className="text-ink-muted">Difficulty</span>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
                disabled={isRunning}
                className="rounded-md border border-rule-strong bg-sheet px-2 py-1.5 text-[14px]"
              >
                <option value="">Medium (default)</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </label>
          </div>
          <label className="mt-4 grid gap-1 text-[13px]">
            <span className="text-ink-muted">Theme or situation (optional)</span>
            <textarea
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
              maxLength={500}
              rows={2}
              disabled={isRunning}
              placeholder="e.g. A hospital network's travel nurses billed overtime twice after a scheduling system change"
              className="rounded-md border border-rule-strong bg-sheet px-2.5 py-1.5 text-[14px]"
            />
          </label>
          <div className="mt-4">
            <Button variant="primary" onClick={() => void start()} disabled={isRunning}>
              {isRunning ? "Generating…" : "Generate"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="mt-3 text-[14px] text-stop">
              {error}
            </p>
          )}
          {job && <Progress job={job} />}
        </div>
      )}
    </div>
  );
}
