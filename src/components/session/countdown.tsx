"use client";

import { useEffect, useRef, useState } from "react";
import { countdownTone, formatClock, spokenDuration, thresholds } from "@/lib/ui/countdown";
import { cn } from "@/utils/cn";

const TONE_TEXT = { calm: "text-ink", warn: "text-flag", danger: "text-stop" } as const;
const TONE_BAR = { calm: "bg-ink/25", warn: "bg-flag", danger: "bg-stop" } as const;

/**
 * Counts down from the server's deadline, using the measured clock offset. The color steps from
 * ink to amber to red; screen readers hear each step once, never the tick.
 */
export function Countdown({
  deadline,
  serverNow,
  frozenAt,
  label,
  limitMs = null,
  held = false,
  rule = false,
}: {
  deadline: string | null;
  serverNow: () => number;
  /** When paused, the clock shows the time left at the moment of pausing. */
  frozenAt?: string | null;
  label: string;
  /** The part's full length, for the warning thresholds and the time rule. */
  limitMs?: number | null;
  /** The deadline passed but is held open for an AI reply ("Don't count AI waits"). */
  held?: boolean;
  /**
   * Draws a thin rule along the bottom of the nearest positioned ancestor that empties as time
   * runs out.
   */
  rule?: boolean;
}) {
  const [now, setNow] = useState(() => serverNow());
  const [announcement, setAnnouncement] = useState("");
  const lastTone = useRef<string | null>(null);

  useEffect(() => {
    if (frozenAt) return;
    setNow(serverNow());
    const t = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(t);
  }, [serverNow, frozenAt]);

  const left = deadline ? Date.parse(deadline) - (frozenAt ? Date.parse(frozenAt) : now) : null;
  const tone = left === null ? "calm" : countdownTone(left, limitMs);

  useEffect(() => {
    if (left === null) return;
    const previous = lastTone.current;
    lastTone.current = tone;
    if (previous === null || previous === tone || tone === "calm") return;
    const { warn, danger } = thresholds(limitMs);
    setAnnouncement(`${spokenDuration(tone === "warn" ? warn : danger)} left in ${label}.`);
  }, [tone, left, limitMs, label]);

  if (left === null) {
    return (
      <span className="flex items-baseline gap-2">
        <span className="text-[12px] text-ink-faint">{label}</span>
        <span className="font-mono text-[15px] text-ink-faint">No timer</span>
      </span>
    );
  }

  const fraction = limitMs ? Math.min(1, Math.max(0, left / limitMs)) : null;
  return (
    <span className="flex items-baseline gap-2">
      <span className="text-[12px] text-ink-faint">{frozenAt ? `${label}, paused` : label}</span>
      <span
        className={cn(
          "font-mono text-[26px] leading-none font-medium tracking-[-0.02em] tabular-nums transition-colors duration-300",
          TONE_TEXT[tone],
          frozenAt && "opacity-60"
        )}
        aria-hidden="true"
      >
        {formatClock(left)}
      </span>
      <span className="sr-only">{formatClock(left)} left</span>
      {held && left <= 0 && (
        <span className="animate-fade-in text-[12px] text-ink-muted">held for an AI reply</span>
      )}
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
      {rule && fraction !== null && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-[-1px] h-0.5"
        >
          <span
            className={cn(
              "block h-full origin-left transition-[transform,background-color] duration-300 ease-linear",
              TONE_BAR[tone]
            )}
            style={{ transform: `scaleX(${fraction})` }}
          />
        </span>
      )}
    </span>
  );
}
