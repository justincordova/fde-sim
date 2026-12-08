"use client";

import { useEffect, useState } from "react";
import { cn } from "@/utils/cn";

function format(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

/** Counts down from the server's deadline, using the measured clock offset. */
export function Countdown({
  deadline,
  serverNow,
  frozenAt,
  label,
}: {
  deadline: string | null;
  serverNow: () => number;
  /** When paused, the clock shows the time left at the moment of pausing. */
  frozenAt?: string | null;
  label: string;
}) {
  const [now, setNow] = useState(() => serverNow());

  useEffect(() => {
    if (frozenAt) return;
    const t = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(t);
  }, [serverNow, frozenAt]);

  if (!deadline) {
    return <span className="font-mono text-[15px] text-ink-faint">No timer</span>;
  }
  const left = Date.parse(deadline) - (frozenAt ? Date.parse(frozenAt) : now);
  const tone = left <= 30_000 ? "text-stop" : left <= 120_000 ? "text-flag" : "text-ink";
  return (
    <span className="flex items-baseline gap-2">
      <span className="text-[12px] text-ink-faint">{label}</span>
      <span className={cn("font-mono text-[26px] font-medium tracking-tight tabular-nums", tone)}>
        {format(left)}
      </span>
      <span className="sr-only">left</span>
    </span>
  );
}
