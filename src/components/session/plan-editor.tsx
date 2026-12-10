"use client";

import { useEffect, useRef } from "react";
import {
  checkPlan,
  joinPlan,
  PLAN_HEADINGS,
  PLAN_HINTS,
  PLAN_WORDS,
  placeSection,
  splitPlan,
} from "@/lib/sessions/deliverable-checks";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";
import { SaveIndicator, useSaveErrorToast } from "./deliverable-editor";
import { useDeliverable } from "./use-session";

/** A box that grows with its text, so the whole plan scrolls as one page. */
function SectionBox({
  value,
  onChange,
  onPaste,
  label,
  placeholder,
  editable,
}: {
  value: string;
  onChange: (value: string) => void;
  onPaste: (length: number) => void;
  label: string;
  placeholder: string;
  editable: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the text changes
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    box.style.height = "auto";
    // scrollHeight leaves out the border, and the box is border-box sized.
    box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      readOnly={!editable}
      onChange={(e) => onChange(e.target.value)}
      onPaste={(e) => onPaste(e.clipboardData.getData("text").length)}
      placeholder={editable ? placeholder : ""}
      aria-label={label}
      spellCheck
      rows={2}
      className={cn(
        "field w-full resize-none overflow-hidden px-3.5 py-2.5 text-[14.5px] leading-[1.6] placeholder:text-ink-faint/80",
        !editable && "border-rule"
      )}
    />
  );
}

/**
 * The plan as six boxes, one per heading. It's still stored as one text with the headings in it
 * (`joinPlan`), so the heading check and the grader read it as before.
 */
export function PlanEditor({
  sessionId,
  label = "Plan",
  hint,
  serverText,
  serverRevision,
  editable,
  tabId,
  serverNow,
  deadline,
  onConflict,
}: {
  sessionId: string;
  label?: string;
  hint: string;
  serverText: string;
  serverRevision: number;
  editable: boolean;
  tabId: string;
  serverNow: () => number;
  deadline: string | null;
  onConflict: () => void;
}) {
  const { text, change, state, message } = useDeliverable({
    sessionId,
    name: "plan",
    serverText,
    serverRevision,
    editable,
    tabId,
    serverNow,
    deadline,
    onConflict,
  });
  useSaveErrorToast(state, message, label);
  const sections = splitPlan(text);
  const words = checkPlan(text).words;
  const inRange = words >= PLAN_WORDS.min && words <= PLAN_WORDS.max;

  const setSection = (index: number, value: string) =>
    change(joinPlan(placeSection(sections, index, value)));

  const logPaste = (length: number) =>
    void api(`/api/sessions/${sessionId}/events`, {
      method: "POST",
      body: { type: "paste", target: "plan", length },
    }).catch(() => undefined);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold">{label}</h3>
          <p className="text-[13px] text-ink-muted">{hint}</p>
        </div>
        <span className="flex shrink-0 items-baseline gap-3">
          <span
            className={cn(
              "font-mono text-[11.5px] tabular-nums transition-colors duration-200",
              inRange ? "text-ledger" : "text-ink-faint"
            )}
            title={`Aim for ${PLAN_WORDS.min}–${PLAN_WORDS.max} words`}
          >
            {words} / {PLAN_WORDS.min}–{PLAN_WORDS.max} words
          </span>
          {editable ? (
            <SaveIndicator state={state} />
          ) : (
            <span className="text-[12px] text-ink-faint">Read-only</span>
          )}
        </span>
      </div>
      {message && <p className="mb-2 animate-fade-in text-[13px] text-flag">{message}</p>}
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-2">
        <ol className="grid gap-4">
          {PLAN_HEADINGS.map((heading, i) => (
            <li key={heading}>
              <p className="mb-1.5 flex items-baseline gap-2 text-[13.5px] font-medium">
                <span className="font-mono text-[11.5px] text-ink-faint tabular-nums">{i + 1}</span>
                {heading}
              </p>
              <SectionBox
                value={sections[i] ?? ""}
                onChange={(v) => setSection(i, v)}
                onPaste={logPaste}
                label={heading}
                placeholder={PLAN_HINTS[heading]}
                editable={editable}
              />
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
