import type { ComponentProps } from "react";
import { cn } from "@/utils/cn";
import { Spinner } from "./spinner";

type Variant = "primary" | "secondary" | "quiet" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-ledger text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(var(--shadow-tint)/0.12)] hover:bg-ledger-strong disabled:bg-rule-strong disabled:shadow-none",
  secondary:
    "border border-rule-strong bg-sheet text-ink hover:border-ink-faint hover:bg-paper/60 disabled:text-ink-faint disabled:hover:border-rule-strong disabled:hover:bg-sheet",
  quiet:
    "text-ink-muted hover:bg-ink/[0.05] hover:text-ink disabled:text-ink-faint disabled:hover:bg-transparent",
  danger: "bg-stop text-on-accent hover:bg-stop/90 disabled:bg-rule-strong",
};

export const buttonClass = (variant: Variant = "secondary", className?: string) =>
  cn(
    "inline-flex h-8 items-center justify-center gap-2 rounded-md px-3.5 text-[14px] font-medium whitespace-nowrap select-none",
    "transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-[var(--ease-out)]",
    "active:scale-[0.97] disabled:cursor-not-allowed disabled:active:scale-100",
    VARIANTS[variant],
    className
  );

/**
 * `busy` keeps the label (so the button doesn't change width) and adds a spinner. Pass a
 * `busyLabel` only when the wait needs explaining.
 */
export function Button({
  variant = "secondary",
  className,
  type = "button",
  busy = false,
  busyLabel,
  children,
  disabled,
  ...props
}: ComponentProps<"button"> & {
  variant?: Variant;
  busy?: boolean;
  busyLabel?: string;
}) {
  return (
    <button
      type={type}
      className={buttonClass(variant, className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...props}
    >
      {busy && <Spinner />}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}
