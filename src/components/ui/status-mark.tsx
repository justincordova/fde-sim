import { cn } from "@/utils/cn";

export type Status = "ok" | "warn" | "fail" | "pending";

const MARKS: Record<Status, { glyph: string; label: string; className: string }> = {
  ok: { glyph: "✓", label: "Passed", className: "bg-ledger-soft text-ledger" },
  warn: { glyph: "!", label: "Needs attention", className: "bg-flag-soft text-flag" },
  fail: { glyph: "✕", label: "Failed", className: "bg-stop-soft text-stop" },
  pending: { glyph: "·", label: "Checking", className: "bg-paper text-ink-faint" },
};

export function StatusMark({ status, className }: { status: Status; className?: string }) {
  const mark = MARKS[status];
  return (
    <span
      role="img"
      aria-label={mark.label}
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[12px] font-medium",
        mark.className,
        className
      )}
    >
      {mark.glyph}
    </span>
  );
}
