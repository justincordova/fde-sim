import { cn } from "@/utils/cn";

/**
 * The mark: a notebook "F" with rising bars. Two raster versions, one per theme, switched with
 * CSS so the right one shows before any script runs.
 */
export function Mark({ size = 28, className }: { size?: number; className?: string }) {
  const file = size > 48 ? 256 : 64;
  return (
    <span
      className={cn("relative inline-block shrink-0", className)}
      style={{ width: size, height: size }}
    >
      {/* biome-ignore lint/performance/noImgElement: tiny static brand asset, no optimization needed */}
      <img
        src={`/brand/logo-${file}.png`}
        alt=""
        width={size}
        height={size}
        className="size-full dark:hidden"
        draggable={false}
      />
      {/* biome-ignore lint/performance/noImgElement: tiny static brand asset, no optimization needed */}
      <img
        src={`/brand/logo-dark-${file}.png`}
        alt=""
        width={size}
        height={size}
        className="hidden size-full dark:block"
        draggable={false}
      />
    </span>
  );
}

/** "fde-sim", with "sim" quieter. Text, never styled like a control. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("text-[16px] font-semibold tracking-[-0.03em] text-navy", className)}>
      fde<span className="text-ink-faint">-sim</span>
    </span>
  );
}
