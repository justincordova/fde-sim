"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  addToast,
  dismissToast,
  type Toast,
  type ToastInput,
  type ToastKind,
} from "@/lib/ui/toast-queue";
import { cn } from "@/utils/cn";
import { Spinner } from "./spinner";

let toasts: Toast[] = [];
let counter = 0;
const listeners = new Set<() => void>();

function set(next: Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

function show(kind: ToastKind, title: string, options: Omit<ToastInput, "kind" | "title"> = {}) {
  const id = `t${++counter}`;
  set(addToast(toasts, { kind, title, ...options }, id));
  return options.key ?? id;
}

type Options = Omit<ToastInput, "kind" | "title">;

/**
 * Feedback for something the user did. Toast only the outcome: field errors stay inline,
 * lasting warnings are banners. Give related toasts the same `key` so they replace each other.
 */
export const toast = {
  success: (title: string, options?: Options) => show("success", title, options),
  error: (title: string, options?: Options) => show("error", title, options),
  info: (title: string, options?: Options) => show("info", title, options),
  loading: (title: string, options?: Options) => show("loading", title, options),
  dismiss: (idOrKey: string) => set(dismissToast(toasts, idOrKey)),
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const EMPTY: Toast[] = [];

const EXIT_MS = 160;

function Icon({ kind }: { kind: ToastKind }) {
  if (kind === "loading") return <Spinner className="mt-[3px] text-ink-muted" />;
  const glyph = { success: "✓", error: "!", info: "i" }[kind];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mt-px inline-flex size-[18px] shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold",
        kind === "success" && "bg-ledger-soft text-ledger",
        kind === "error" && "bg-stop-soft text-stop",
        kind === "info" && "bg-paper text-ink-muted"
      )}
    >
      {glyph}
    </span>
  );
}

function ToastView({ item, paused }: { item: Toast; paused: boolean }) {
  const [leaving, setLeaving] = useState(false);
  const remaining = useRef(item.duration);
  const startedAt = useRef(0);

  // A replaced toast (same key) gets its full time again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: restart only when the toast is replaced
  useEffect(() => {
    remaining.current = item.duration;
    setLeaving(false);
  }, [item.version]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a replaced toast (new version) restarts its timer
  useEffect(() => {
    if (paused || leaving || remaining.current === null) return;
    startedAt.current = Date.now();
    const timer = setTimeout(() => setLeaving(true), remaining.current);
    return () => {
      clearTimeout(timer);
      if (remaining.current !== null) {
        remaining.current = Math.max(600, remaining.current - (Date.now() - startedAt.current));
      }
    };
  }, [paused, leaving, item.version]);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => toast.dismiss(item.id), EXIT_MS);
    return () => clearTimeout(timer);
  }, [leaving, item.id]);

  return (
    <li
      role={item.kind === "error" ? "alert" : "status"}
      className={cn(
        "group pointer-events-auto flex w-[360px] max-w-[calc(100vw-32px)] items-start gap-3 rounded-lg bg-sheet px-4 py-3 shadow-float",
        "transition-[opacity,transform] duration-300 ease-[var(--ease-out)] starting:translate-y-2 starting:scale-[0.97] starting:opacity-0",
        leaving && "translate-y-1 scale-[0.98] opacity-0 duration-150"
      )}
    >
      <Icon kind={item.kind} />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] leading-5 font-medium">{item.title}</p>
        {item.description && (
          <p className="mt-0.5 text-[13px] leading-[18px] break-words text-ink-muted">
            {item.description}
          </p>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => setLeaving(true)}
        className="-mr-1.5 flex size-6 shrink-0 items-center justify-center rounded text-[15px] text-ink-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
      >
        ×
      </button>
    </li>
  );
}

/** Mounted once in the root layout. Timers pause while hovered or while the tab is hidden. */
export function Toaster() {
  const items = useSyncExternalStore(
    subscribe,
    () => toasts,
    () => EMPTY
  );
  const [hovered, setHovered] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  return (
    <section
      aria-label="Notifications"
      className="toaster pointer-events-none fixed right-4 bottom-4 z-50"
    >
      <ol
        className="flex flex-col items-end gap-2"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {items.map((item) => (
          <ToastView key={item.id} item={item} paused={hovered || hidden} />
        ))}
      </ol>
    </section>
  );
}
