import { cn } from "@/utils/cn";

/**
 * A placeholder block in the shape of the content it stands in for. It fades in after a short
 * delay, so a fast load never flashes it, then pulses gently.
 */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block rounded-[5px] bg-rule/70 [animation:fade-in_200ms_var(--ease-out)_150ms_both,skeleton_1.6s_ease-in-out_350ms_infinite]",
        className
      )}
    />
  );
}

/** Lines of text, the last one shorter, like a paragraph. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span className={cn("grid gap-2", className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholder lines have no identity
          key={i}
          className={cn("h-3", i === lines - 1 && lines > 1 ? "w-3/5" : "w-full")}
        />
      ))}
    </span>
  );
}
