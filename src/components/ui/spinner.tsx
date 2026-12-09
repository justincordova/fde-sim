import { cn } from "@/utils/cn";

/** A small ring for a button whose action is in flight. Spins fast: waits feel shorter. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-3.5 shrink-0 animate-spin-fast rounded-full border-[1.5px] border-current border-r-transparent opacity-80",
        className
      )}
    />
  );
}
