"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { PublicSession } from "@/lib/sessions/view";
import { cn } from "@/utils/cn";
import { Countdown } from "./countdown";

export const STEP_LABELS = ["Read", "Ask", "Count", "Plan", "Note"] as const;

/** A button that asks for a second click before acting. */
function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  variant = "secondary",
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  variant?: "primary" | "secondary" | "quiet";
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!armed) {
    return (
      <Button variant={variant} onClick={() => setArmed(true)}>
        {label}
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-1">
      <Button
        variant="primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setArmed(false);
          }
        }}
      >
        {confirmLabel}
      </Button>
      <Button variant="quiet" onClick={() => setArmed(false)}>
        Cancel
      </Button>
    </span>
  );
}

function StepStrip({
  session,
  onStep,
}: {
  session: PublicSession;
  onStep: (step: number) => Promise<void>;
}) {
  const exam = session.mode === "exam";
  return (
    <ol className="flex items-center gap-1" aria-label="Part 1 steps">
      {STEP_LABELS.map((label, i) => {
        const step = i + 1;
        const current = step === session.step;
        const reachable = exam ? step === session.step + 1 : step <= session.maxStep + 1;
        const done = step < session.step || (!exam && step <= session.maxStep && !current);
        return (
          <li key={label}>
            <button
              type="button"
              disabled={current || !reachable}
              aria-current={current ? "step" : undefined}
              onClick={() => void onStep(step)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px]",
                current && "bg-ink text-paper",
                !current && reachable && "text-ink hover:bg-paper",
                !current && !reachable && (done ? "text-ink-muted" : "text-ink-faint")
              )}
            >
              <span className="font-mono text-[11px] opacity-70">{step}</span>
              {label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function SessionHeader({
  session,
  serverNow,
  onStep,
  onTransition,
}: {
  session: PublicSession;
  serverNow: () => number;
  onStep: (step: number) => Promise<void>;
  onTransition: (action: string) => Promise<void>;
}) {
  const s = session;
  const part = s.state === "part2" ? "Part 2" : s.state === "part1" ? "Part 1" : null;
  const deadline =
    s.state === "part1" ? s.part1.deadline : s.state === "part2" ? s.part2.deadline : null;
  const canPause =
    s.mode === "practice" && s.timers.enabled && (s.state === "part1" || s.state === "part2");
  const nextStep = s.state === "part1" && s.step < 5 && !s.pausedAt;

  return (
    <div className="border-b border-rule bg-sheet">
      <div className="mx-auto flex max-w-[1600px] items-center gap-6 px-6 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] text-ink-faint">
            <Link href="/" className="hover:text-ink">
              Practice
            </Link>{" "}
            / {s.mode === "exam" ? "Exam" : "Practice"} session
          </p>
          <h1 className="truncate text-[17px] font-semibold tracking-tight">{s.scenario.title}</h1>
        </div>
        {s.state === "part1" && !s.pausedAt && <StepStrip session={s} onStep={onStep} />}
        {part && (
          <Countdown label={part} deadline={deadline} serverNow={serverNow} frozenAt={s.pausedAt} />
        )}
        <div className="flex items-center gap-2">
          {nextStep && (
            <Button variant="primary" onClick={() => void onStep(s.step + 1)}>
              Next step
            </Button>
          )}
          {canPause && !s.pausedAt && (
            <Button onClick={() => void onTransition("pause")}>Pause</Button>
          )}
          {s.state === "part1" && !s.pausedAt && (
            <ConfirmButton
              label="Finish Part 1"
              confirmLabel="Finish Part 1 now"
              variant={s.step === 5 ? "primary" : "secondary"}
              onConfirm={() => onTransition("finish-part1")}
            />
          )}
          {s.state === "part2" && !s.pausedAt && (
            <ConfirmButton
              label="Finish session"
              confirmLabel="Finish and hand in"
              onConfirm={() => onTransition("finish")}
            />
          )}
          {(s.state === "part1" || s.state === "between" || s.state === "part2") && (
            <ConfirmButton
              label="Abandon"
              confirmLabel="Abandon session"
              variant="quiet"
              onConfirm={() => onTransition("abandon")}
            />
          )}
        </div>
      </div>
    </div>
  );
}
