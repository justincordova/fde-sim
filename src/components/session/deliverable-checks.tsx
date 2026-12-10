"use client";

import { checkNote } from "@/lib/sessions/deliverable-checks";
import { cn } from "@/utils/cn";

/** Live word count against the note's 60-word limit. */
export function NoteChecks({ text }: { text: string }) {
  const c = checkNote(text);
  return (
    <span
      className={cn(
        "font-mono text-[11.5px] tabular-nums transition-colors duration-200",
        c.withinLimit ? "text-ink-faint" : "text-flag"
      )}
      title={c.withinLimit ? undefined : "Over the 60-word limit"}
    >
      {c.words} / {c.max} words
    </span>
  );
}
