"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import type { PublicSession } from "@/lib/sessions/view";
import { CheckpointTimeline } from "./checkpoint-timeline";
import { Countdown } from "./countdown";

const DISARM_MS = 5000;

/**
 * A button that asks for a second click before acting. The confirmation takes focus, and backs
 * out on Escape, on Cancel, or by itself after a few seconds.
 */
function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  variant = "secondary",
  danger = false,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  variant?: "primary" | "secondary" | "quiet";
  danger?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!armed || busy) return;
    confirmRef.current?.focus();
    const timer = setTimeout(() => setArmed(false), DISARM_MS);
    return () => clearTimeout(timer);
  }, [armed, busy]);

  const disarm = () => {
    setArmed(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  if (!armed) {
    return (
      <Button ref={triggerRef} variant={variant} onClick={() => setArmed(true)}>
        {label}
      </Button>
    );
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape backs out of the confirmation
    <span
      className="flex animate-fade-in items-center gap-1"
      onKeyDown={(e) => {
        if (e.key === "Escape") disarm();
      }}
    >
      <Button
        ref={confirmRef}
        variant={danger ? "danger" : "primary"}
        busy={busy}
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
      {!busy && (
        <Button variant="quiet" onClick={disarm}>
          Cancel
        </Button>
      )}
    </span>
  );
}

export function SessionHeader({
  session,
  serverNow,
  aiInFlight,
  onTransition,
}: {
  session: PublicSession;
  serverNow: () => number;
  /** AI calls from this tab still waiting for a reply. */
  aiInFlight: boolean;
  onTransition: (action: string) => Promise<void>;
}) {
  const s = session;
  const part = s.state === "part2" ? "Part 2" : s.state === "part1" ? "Part 1" : null;
  const deadline =
    s.state === "part1" ? s.part1.deadline : s.state === "part2" ? s.part2.deadline : null;
  const limitMinutes = s.state === "part2" ? s.timers.part2Minutes : s.timers.part1Minutes;
  const canPause =
    s.mode === "practice" && s.timers.enabled && (s.state === "part1" || s.state === "part2");

  return (
    <div className="relative border-b border-rule bg-sheet">
      <div className="mx-auto flex max-w-[1600px] items-center gap-6 px-6 py-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate text-[12px] text-ink-faint">
            <Pill
              tone={s.mode === "exam" ? "flag" : "neutral"}
              className="h-[18px] px-1.5 text-[10.5px]"
            >
              {s.mode === "exam" ? "Exam" : "Practice"}
            </Pill>
          </p>
          <h1
            className="truncate text-[17px] font-semibold tracking-[-0.01em]"
            title={s.scenario.title}
          >
            {s.scenario.title}
          </h1>
        </div>
        {s.state === "part1" && !s.pausedAt && (
          <CheckpointTimeline session={s} serverNow={serverNow} />
        )}
        {part && (
          <span className="flex h-10 items-center rounded-lg border border-rule bg-sheet-2/50 px-3">
            <Countdown
              label={part}
              deadline={deadline}
              serverNow={serverNow}
              frozenAt={s.pausedAt}
              limitMs={s.timers.enabled ? limitMinutes * 60_000 : null}
              held={s.ignoreAiWait && aiInFlight}
              rule
            />
          </span>
        )}
        <div className="flex items-center gap-2">
          {canPause && !s.pausedAt && (
            <Button onClick={() => void onTransition("pause")}>Pause</Button>
          )}
          {s.state === "part1" && !s.pausedAt && (
            <ConfirmButton
              label="Finish Part 1"
              confirmLabel="Finish Part 1 now"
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
              danger
              onConfirm={() => onTransition("abandon")}
            />
          )}
        </div>
      </div>
    </div>
  );
}
