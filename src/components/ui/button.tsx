import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/utils/cn";

type Variant = "primary" | "secondary" | "quiet";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-ledger text-white hover:bg-ledger-strong disabled:bg-rule-strong disabled:text-white",
  secondary:
    "border border-rule-strong bg-sheet text-ink hover:border-ink-muted disabled:text-ink-faint disabled:hover:border-rule-strong",
  quiet: "text-ink-muted hover:text-ink disabled:text-ink-faint",
};

export function Button({
  variant = "secondary",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-1.5 text-[14px] font-medium transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100",
        VARIANTS[variant],
        className
      )}
      {...props}
    />
  );
}
