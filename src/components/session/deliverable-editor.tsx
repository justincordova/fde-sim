"use client";

import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";
import { type SaveState, useDeliverable } from "./use-session";

const STATE_TEXT: Record<SaveState, string> = {
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Unsaved changes",
  locked: "Locked",
  error: "Not saved",
};

export function SaveIndicator({ state }: { state: SaveState }) {
  return (
    <span
      role="status"
      className={cn(
        "text-[12px]",
        state === "saved" && "text-ink-faint",
        (state === "saving" || state === "unsaved") && "text-ink-muted",
        (state === "error" || state === "locked") && "text-stop"
      )}
    >
      {STATE_TEXT[state]}
    </span>
  );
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

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-baseline justify-between">
        <div>
          <h3 className="text-[15px] font-semibold">{label}</h3>
          <p className="text-[13px] text-ink-muted">{hint}</p>
        </div>
        <span className="flex items-baseline gap-3">
          <span className="text-[12px] text-ink-faint">{words} words</span>
          {editable ? (
            <SaveIndicator state={state} />
          ) : (
            <span className="text-[12px] text-ink-faint">Read-only</span>
          )}
        </span>
      </div>
      {message && <p className="mb-2 text-[13px] text-flag">{message}</p>}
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
          "min-h-0 flex-1 resize-none rounded-md border px-4 py-3 text-[15px] leading-[1.65]",
          editable ? "border-rule-strong bg-sheet" : "border-rule bg-paper text-ink-muted"
        )}
      />
    </div>
  );
}
