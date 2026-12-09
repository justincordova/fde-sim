"use client";

import { cn } from "@/utils/cn";
import { toast } from "./toast";

/** Copies text and confirms with a toast. Sits quietly in a corner until hovered or focused. */
export function CopyButton({
  text,
  what = "Copied",
  className,
  tone = "light",
}: {
  text: string;
  /** The toast title, e.g. "Command copied". */
  what?: string;
  className?: string;
  tone?: "light" | "dark";
}) {
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => toast.success(what, { key: "copy" }),
          () =>
            toast.error("Couldn't copy", {
              key: "copy",
              description: "Select the text and copy it by hand.",
            })
        )
      }
      className={cn(
        "rounded px-1.5 py-0.5 text-[11.5px] font-medium transition-[color,background-color,opacity] duration-100",
        tone === "dark"
          ? "text-code-ink/60 hover:bg-code-ink/10 hover:text-code-ink"
          : "text-ink-faint hover:bg-ink/[0.05] hover:text-ink",
        className
      )}
    >
      Copy
    </button>
  );
}
