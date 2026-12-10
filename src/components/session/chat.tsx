"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Shimmer } from "@/components/ui/shimmer";
import { cn } from "@/utils/cn";

/** Tallest the message box grows before it scrolls. */
const COMPOSER_MAX_PX = 168;

/**
 * A message box: Enter sends, Shift+Enter adds a line. It starts one line tall, level with the
 * send button, and grows with the text. The text leaves the box as soon as it's
 * sent (the message shows in the list right away) and comes back if sending fails.
 */
export function Composer({
  placeholder,
  disabled,
  pending,
  onSend,
  sendLabel = "Send",
  maxLength = 4000,
}: {
  placeholder: string;
  disabled: boolean;
  pending: boolean;
  onSend: (text: string) => Promise<boolean>;
  sendLabel?: string;
  /** The server's limit for this chat, in characters. */
  maxLength?: number;
}) {
  const [text, setText] = useState("");
  const boxRef = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the text changes
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.height = "auto";
    // scrollHeight leaves out the border, and the box is border-box sized.
    const border = box.offsetHeight - box.clientHeight;
    box.style.height = `${Math.min(box.scrollHeight + border, COMPOSER_MAX_PX)}px`;
    box.style.overflowY = box.scrollHeight > COMPOSER_MAX_PX ? "auto" : "hidden";
  }, [text]);
  const submit = async () => {
    const value = text.trim();
    if (!value || disabled || pending) return;
    setText("");
    const sent = await onSend(value);
    // Put the message back, unless something new was typed in the meantime.
    if (!sent) setText((current) => (current === "" ? value : current));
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
        ref={boxRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
        rows={1}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={placeholder}
        maxLength={maxLength}
        className="field min-h-10 flex-1 resize-none px-3 py-[9px] text-[14px] leading-[20px]"
      />
      {text.length > maxLength * 0.8 && (
        <span
          aria-live="polite"
          className={cn(
            "mb-2.5 shrink-0 font-mono text-[11px] tabular-nums",
            text.length >= maxLength ? "text-stop" : "text-ink-faint"
          )}
        >
          {text.length.toLocaleString()}/{maxLength.toLocaleString()}
        </span>
      )}
      <Button
        type="submit"
        variant="primary"
        busy={pending}
        disabled={disabled || !text.trim()}
        className="h-10 min-w-[84px]"
      >
        {sendLabel}
      </Button>
    </form>
  );
}

/**
 * Scrolls to the newest message whenever the list grows: instantly on first show, smoothly after.
 * `children` gets `isNew(index)`, true for messages that arrived while the list was on screen, so
 * only those animate in (reopening a tab doesn't replay the whole conversation).
 */
export function MessageList({
  children,
  count,
  pending = false,
  empty,
}: {
  children: (isNew: (index: number) => boolean) => ReactNode;
  count: number;
  pending?: boolean;
  empty: string;
}) {
  const end = useRef<HTMLDivElement>(null);
  const [initialCount] = useState(count);
  const mounted = useRef(false);
  useEffect(() => {
    if (count > 0 || pending) {
      end.current?.scrollIntoView({ block: "end", behavior: mounted.current ? "smooth" : "auto" });
    }
    mounted.current = true;
  }, [count, pending]);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pr-1" aria-live="polite">
      {count === 0 && !pending ? (
        <p className="max-w-[52ch] pt-2 text-[14px] leading-relaxed text-ink-faint">{empty}</p>
      ) : (
        children((index) => index >= initialCount)
      )}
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

/** The reply that's on its way: where it will appear, with a shimmering line in place of text. */
export function Replying({ who, text, avatar }: { who: string; text: string; avatar?: string }) {
  return (
    <div className="mb-4 flex animate-fade-in flex-col items-start [animation-delay:120ms]">
      <span className="mb-1.5 flex items-center gap-1.5 text-[12px] text-ink-faint">
        {avatar && <Avatar name={avatar} size={18} />}
        {who}
      </span>
      <Shimmer className="px-0.5 py-1 text-[14px]">{text}</Shimmer>
    </div>
  );
}

export function Bubble({
  from,
  who,
  children,
  late,
  animate = false,
  sending = false,
  avatar,
}: {
  from: "user" | "other" | "error";
  who: string;
  /** A name to show initials for, beside the sender label. */
  avatar?: string;
  children: ReactNode;
  late?: boolean;
  animate?: boolean;
  /** Shown before the server has it: slightly faded until the reply confirms it. */
  sending?: boolean;
}) {
  return (
    <div
      className={cn(
        "mb-4 flex flex-col",
        from === "user" ? "items-end" : "items-start",
        animate && "animate-rise-in"
      )}
    >
      <span className="mb-1.5 flex items-center gap-1.5 text-[12px] text-ink-faint">
        {avatar && <Avatar name={avatar} size={18} />}
        {who}
        {late && <LateTag />}
      </span>
      <div
        className={cn(
          "max-w-[88%] rounded-lg px-3.5 py-2.5 text-[14px] leading-relaxed break-words whitespace-pre-wrap transition-opacity duration-200",
          from === "user" && "bg-ledger-soft text-ink",
          from === "other" && "border border-rule bg-sheet",
          from === "error" && "bg-stop-soft text-stop",
          sending && "opacity-70"
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Pending state for a chat: the message being sent, and a send function that tracks it. */
export function usePendingSend(send: (text: string) => Promise<void>) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onSend = async (text: string) => {
    setPending(text);
    setError(null);
    try {
      await send(text);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setPending(null);
    }
  };
  return { pending, error, onSend };
}

export function ChatError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="mb-2 animate-fade-in text-[13px] text-stop">
      {/[.!?]$/.test(error.trim()) ? error : `${error}.`} Your message is back in the box, so you
      can send it again.
    </p>
  );
}
