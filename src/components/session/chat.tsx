"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";

/** A message box: Enter sends, Shift+Enter adds a line. Disabled while a reply is pending. */
export function Composer({
  placeholder,
  disabled,
  pending,
  onSend,
  sendLabel = "Send",
}: {
  placeholder: string;
  disabled: boolean;
  pending: boolean;
  onSend: (text: string) => Promise<boolean>;
  sendLabel?: string;
}) {
  const [text, setText] = useState("");
  const submit = async () => {
    const value = text.trim();
    if (!value || disabled || pending) return;
    if (await onSend(value)) setText("");
  };
  return (
    <form
      className="flex items-end gap-2 border-t border-rule pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
        rows={2}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={placeholder}
        className="min-h-[52px] flex-1 resize-y rounded-md border border-rule-strong bg-sheet px-3 py-2 text-[14px] leading-relaxed disabled:bg-paper disabled:text-ink-faint"
      />
      <Button type="submit" variant="primary" disabled={disabled || pending || !text.trim()}>
        {pending ? "Waiting…" : sendLabel}
      </Button>
    </form>
  );
}

/** Scrolls to the newest message whenever the list grows. */
export function MessageList({
  children,
  count,
  empty,
}: {
  children: ReactNode;
  count: number;
  empty: string;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (count > 0) end.current?.scrollIntoView({ block: "end" });
  }, [count]);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pr-1" aria-live="polite">
      {count === 0 ? <p className="pt-2 text-[14px] text-ink-faint">{empty}</p> : children}
      <div ref={end} />
    </div>
  );
}

export function LateTag() {
  return (
    <span className="ml-2 rounded bg-flag-soft px-1.5 py-0.5 text-[11px] font-medium text-flag">
      After the deadline, doesn't count
    </span>
  );
}

export function Bubble({
  from,
  who,
  children,
  late,
}: {
  from: "user" | "other" | "error";
  who: string;
  children: ReactNode;
  late?: boolean;
}) {
  return (
    <div className={cn("mb-4 flex flex-col", from === "user" ? "items-end" : "items-start")}>
      <span className="mb-1 text-[12px] text-ink-faint">
        {who}
        {late && <LateTag />}
      </span>
      <div
        className={cn(
          "max-w-[88%] rounded-lg px-3.5 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap",
          from === "user" && "bg-ledger-soft text-ink",
          from === "other" && "border border-rule bg-sheet",
          from === "error" && "bg-stop-soft text-stop"
        )}
      >
        {children}
      </div>
    </div>
  );
}
