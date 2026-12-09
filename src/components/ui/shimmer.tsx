import { cn } from "@/utils/cn";

/** Status text for an AI or long-running wait: muted, with a light band sweeping across it. */
export function Shimmer({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span role="status" className={cn("shimmer-text text-[13px]", className)}>
      {children}
    </span>
  );
}
