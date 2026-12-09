"use client";

import { checkNote, checkPlan, PLAN_WORDS } from "@/lib/sessions/deliverable-checks";
import { cn } from "@/utils/cn";

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-baseline gap-1.5", ok ? "text-ink-muted" : "text-ink")}>
      <span
        aria-hidden="true"
        className={cn("font-mono text-[11px]", ok ? "text-ledger" : "text-ink-faint")}
      >
        {ok ? "✓" : "·"}
      </span>
      {children}
    </span>
  );
}

/** Live, advisory checks under the plan: the six headings and the 200–300 word target. */
export function PlanChecks({ text }: { text: string }) {
  const c = checkPlan(text);
  const allHeadings = c.headings.missing.length === 0;
  return (
    <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[12.5px]">
      <Check ok={allHeadings}>
        Headings{" "}
        <span className="font-mono tabular-nums">
          {c.headings.found.length}/{c.headings.total}
        </span>
        {!allHeadings && (
          <span className="text-ink-faint">missing: {c.headings.missing.join(", ")}</span>
        )}
      </Check>
      <Check ok={c.wordsInRange}>
        <span className="font-mono tabular-nums">{c.words}</span> words
        <span className="text-ink-faint">
          aim for {PLAN_WORDS.min}–{PLAN_WORDS.max}
        </span>
      </Check>
    </p>
  );
}

/** Live word count against the note's 60-word limit. */
export function NoteChecks({ text }: { text: string }) {
  const c = checkNote(text);
  return (
    <p className="text-[12.5px]">
      <span
        className={cn("font-mono tabular-nums", c.withinLimit ? "text-ink-muted" : "text-flag")}
      >
        {c.words} / {c.max} words
      </span>
      {!c.withinLimit && <span className="ml-2 text-flag">Over the limit</span>}
    </p>
  );
}
