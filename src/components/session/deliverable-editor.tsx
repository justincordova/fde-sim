"use client";

import { type ReactNode, useEffect } from "react";
import { toast } from "@/components/ui/toast";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";
import { type SaveState, useDeliverable } from "./use-session";

const STATE_TEXT: Record<SaveState, string> = {
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Editing",
  locked: "Locked",
  error: "Not saved",
};

const DOT: Record<SaveState, string> = {
  saved: "bg-ledger",
  saving: "bg-ink-faint",
  unsaved: "bg-ink-faint",
  locked: "bg-stop",
  error: "bg-stop",
};

/**
 * Quiet while things are fine (a small dot and a word), red only when a save failed. Screen
 * readers hear only the problems, not every keystroke's "Saving…".
 */
export function SaveIndicator({ state }: { state: SaveState }) {
  const problem = state === "error" || state === "locked";
  return (
    <span
      role={problem ? "alert" : undefined}
      className={cn(
        "inline-flex items-center gap-1.5 text-[12px] transition-colors duration-200",
        state === "saved" && "text-ink-faint",
        (state === "saving" || state === "unsaved") && "text-ink-muted",
        problem && "font-medium text-stop"
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full transition-colors duration-200",
          DOT[state],
          state === "saving" && "animate-skeleton"
        )}
      />
      {STATE_TEXT[state]}
    </span>
  );
}

/** One toast per failed save, keyed by deliverable so retries replace it rather than stack. */
export function useSaveErrorToast(state: SaveState, message: string | null, label: string) {
  useEffect(() => {
    if (state !== "error" || !message) return;
    toast.error(`${label} not saved`, {
      key: `save-${label}`,
      description: `${message} Your edits are kept in this browser.`,
    });
  }, [state, message, label]);
}

export function DeliverableEditor({
  sessionId,
  name,
  label,
  hint,
  placeholder,
  serverText,
  serverRevision,
  editable,
  tabId,
  serverNow,
  deadline,
  onConflict,
  checks,
}: {
  sessionId: string;
  name: "plan" | "note" | "summary";
  label: string;
  hint: string;
  placeholder: string;
  serverText: string;
  serverRevision: number;
  editable: boolean;
  tabId: string;
  serverNow: () => number;
  deadline: string | null;
  onConflict: () => void;
  /** Live checks shown under the editor; they replace the plain word count. */
  checks?: (text: string) => ReactNode;
}) {
  const { text, change, state, message } = useDeliverable({
    sessionId,
    name,
    serverText,
    serverRevision,
    editable,
    tabId,
    serverNow,
    deadline,
    onConflict,
  });
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  useSaveErrorToast(state, message, label);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-baseline justify-between">
        <div>
          <h3 className="text-[15px] font-semibold">{label}</h3>
          <p className="text-[13px] text-ink-muted">{hint}</p>
        </div>
        <span className="flex items-baseline gap-3">
          {!checks && (
            <span className="font-mono text-[11.5px] text-ink-faint tabular-nums">
              {words} {words === 1 ? "word" : "words"}
            </span>
          )}
          {editable ? (
            <SaveIndicator state={state} />
          ) : (
            <span className="text-[12px] text-ink-faint">Read-only</span>
          )}
        </span>
      </div>
      {message && <p className="mb-2 animate-fade-in text-[13px] text-flag">{message}</p>}
      <textarea
        value={text}
        readOnly={!editable}
        onChange={(e) => change(e.target.value)}
        onPaste={(e) =>
          void api(`/api/sessions/${sessionId}/events`, {
            method: "POST",
            body: { type: "paste", target: name, length: e.clipboardData.getData("text").length },
          }).catch(() => undefined)
        }
        placeholder={placeholder}
        aria-label={label}
        spellCheck
        className={cn(
          "field min-h-0 flex-1 resize-none px-4 py-3 text-[15px] leading-[1.65] placeholder:text-ink-faint/80",
          !editable && "border-rule"
        )}
      />
      {checks && <div className="mt-2">{checks(text)}</div>}
    </div>
  );
}
