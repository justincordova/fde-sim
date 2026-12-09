import { cn } from "@/utils/cn";

export type PillTone = "neutral" | "ledger" | "flag" | "stop";

const TONES: Record<PillTone, string> = {
  neutral: "border-rule-strong/70 bg-sheet-2 text-ink-muted",
  ledger: "border-ledger/25 bg-ledger-soft text-ledger",
  flag: "border-flag/25 bg-flag-soft text-flag",
  stop: "border-stop/25 bg-stop-soft text-stop",
};

/** A small rounded status label. `dot` adds a leading dot; `live` makes it pulse. */
export function Pill({
  tone = "neutral",
  dot = false,
  live = false,
  className,
  children,
}: {
  tone?: PillTone;
  dot?: boolean;
  live?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full border px-2 text-[11.5px] font-medium whitespace-nowrap",
        TONES[tone],
        className
      )}
    >
      {dot && (
        <span className="relative flex size-1.5">
          {live && (
            <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-50 motion-reduce:hidden" />
          )}
          <span className="relative size-1.5 rounded-full bg-current" />
        </span>
      )}
      {children}
    </span>
  );
}
