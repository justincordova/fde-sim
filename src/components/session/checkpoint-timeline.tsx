"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/toast";
import type { PublicSession } from "@/lib/sessions/view";
import { cn } from "@/utils/cn";
import { latestDeliverableText } from "./use-session";

const CHECKPOINTS = [
  { key: "plan", label: "Plan", nudge: "Start the plan now, so it's in shape when Part 1 ends." },
  {
    key: "note",
    label: "Note",
    nudge: "Start the note to the client now. Keep it under 60 words.",
  },
] as const;

/**
 * A thin Part 1 timeline with the plan and note checkpoints. Passing one while that deliverable
 * is still empty shows a quiet toast, once, and only if it passed while the page was open.
 */
export function CheckpointTimeline({
  session,
  serverNow,
}: {
  session: PublicSession;
  serverNow: () => number;
}) {
  const [now, setNow] = useState(() => serverNow());
  const previous = useRef<number | null>(null);

  useEffect(() => {
    setNow(serverNow());
    const t = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(t);
  }, [serverNow]);

  const deadline = session.part1.deadline;
  const length = session.timers.part1Minutes * 60_000;
  const start = deadline ? Date.parse(deadline) - length : null;

  useEffect(() => {
    const before = previous.current;
    previous.current = now;
    if (before === null) return;
    for (const { key, label, nudge } of CHECKPOINTS) {
      const at = session.checkpoints[key];
      if (!at || before >= Date.parse(at) || now < Date.parse(at)) continue;
      const text = latestDeliverableText(session.id, key, session.deliverables[key]);
      if (text.trim()) continue;
      toast.info(`${label} checkpoint`, { key: `checkpoint-${key}`, description: nudge });
    }
  }, [now, session]);

  if (start === null || length <= 0) return null;
  const position = (iso: string) => Math.min(1, Math.max(0, (Date.parse(iso) - start) / length));
  const elapsed = Math.min(1, Math.max(0, (now - start) / length));
  const marks = CHECKPOINTS.flatMap(({ key, label }) => {
    const at = session.checkpoints[key];
    if (!at) return [];
    const p = position(at);
    return [
      {
        key,
        label,
        p,
        minute: Math.round(p * session.timers.part1Minutes),
        passed: now >= Date.parse(at),
      },
    ];
  });

  return (
    <div className="w-56 pt-1">
      <span className="sr-only">
        Checkpoints: {marks.map((m) => `${m.label} by minute ${m.minute}`).join(", ")}
      </span>
      <div aria-hidden="true" className="relative h-1 rounded-full bg-rule">
        <span
          className="absolute inset-0 origin-left rounded-full bg-ink/25 transition-transform duration-1000 ease-linear"
          style={{ transform: `scaleX(${elapsed})` }}
        />
        {marks.map((m) => (
          <span
            key={m.key}
            className={cn(
              "absolute -top-[3px] h-2.5 w-px",
              m.passed ? "bg-ink-muted" : "bg-ink-faint"
            )}
            style={{ left: `${m.p * 100}%` }}
          />
        ))}
      </div>
      <div aria-hidden="true" className="relative mt-1 h-4">
        {marks.map((m) => (
          <span
            key={m.key}
            title={`${m.label} by minute ${m.minute}`}
            className={cn(
              "absolute -translate-x-1/2 text-[11.5px] leading-none whitespace-nowrap",
              m.passed ? "text-ink-muted" : "text-ink-faint"
            )}
            style={{ left: `${m.p * 100}%` }}
          >
            {m.label}
          </span>
        ))}
      </div>
    </div>
  );
}
