"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { clampSplit, SPLIT_DEFAULT, sanitizeOpen, toggleTab } from "@/lib/ui/tab-layout";
import { cn } from "@/utils/cn";

export interface WorkspaceTab {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Shows a dot on the tab, e.g. an unread client message. */
  attention?: boolean;
  render: () => ReactNode;
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/**
 * Toggleable tabs over a split screen. The first open tab fills the screen, a second splits it
 * on the right, a third replaces the right pane. Tabs stay mounted once opened, so a chat draft
 * or the editor survives being hidden.
 */
export function TabWorkspace({
  tabs,
  storageKey,
  defaultOpen,
  defaultSplit = SPLIT_DEFAULT,
  onOpenChange,
}: {
  tabs: WorkspaceTab[];
  /** Where the open tabs are remembered, per session and part. */
  storageKey: string;
  defaultOpen: string[];
  /** Where the divider starts, in percent of the width for the left pane. */
  defaultSplit?: number;
  onOpenChange?: (open: string[]) => void;
}) {
  const ids = tabs.map((t) => t.id);
  const [open, setOpen] = useState<string[]>(defaultOpen);
  const [mounted, setMounted] = useState<Set<string>>(() => new Set(defaultOpen));
  const [split, setSplit] = useState(defaultSplit);
  const splitKey = `${storageKey}:split`;
  const [dragging, setDragging] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const idsKey = ids.join(",");

  useEffect(() => {
    const known = idsKey.split(",");
    const saved = sanitizeOpen(readJson(storageKey), known);
    if (saved) {
      setOpen(saved);
      setMounted((m) => new Set([...m, ...saved]));
    }
    const savedSplit = readJson(`${storageKey}:split`);
    if (typeof savedSplit === "number") setSplit(clampSplit(savedSplit));
  }, [storageKey, idsKey]);

  const toggle = useCallback(
    (id: string) => {
      setOpen((current) => {
        const next = toggleTab(current, id);
        localStorage.setItem(storageKey, JSON.stringify(next));
        return next;
      });
      setMounted((m) => (m.has(id) ? m : new Set([...m, id])));
    },
    [storageKey]
  );

  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  useEffect(() => {
    onOpenChangeRef.current?.(open);
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      const n = /^Digit([1-9])$/.exec(e.code)?.[1];
      const tab = n ? ids[Number(n) - 1] : undefined;
      if (!tab) return;
      e.preventDefault();
      toggle(tab);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ids, toggle]);

  const onDividerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const row = rowRef.current;
    if (!row) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    setDragging(true);
    const rect = row.getBoundingClientRect();
    let last = split;
    const onMove = (ev: PointerEvent) => {
      last = clampSplit(((ev.clientX - rect.left) / rect.width) * 100);
      setSplit(last);
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      setDragging(false);
      localStorage.setItem(splitKey, JSON.stringify(last));
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };

  const resetSplit = () => {
    setSplit(defaultSplit);
    localStorage.setItem(splitKey, JSON.stringify(defaultSplit));
  };

  const onDividerKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = split - step;
    else if (e.key === "ArrowRight") next = split + step;
    else if (e.key === "Home") next = defaultSplit;
    if (next === null) return;
    e.preventDefault();
    const clamped = clampSplit(next);
    setSplit(clamped);
    localStorage.setItem(splitKey, JSON.stringify(clamped));
  };

  const [left, right] = open;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="toolbar"
        aria-label="Workspace tabs"
        className="flex shrink-0 items-center gap-3 border-b border-rule bg-sheet px-3 py-1.5"
      >
        {/* Two equal flexible sides keep the tabs centered whatever the hint's length. */}
        <span aria-hidden="true" className="min-w-0 flex-1 basis-0" />
        <div className="flex shrink-0 items-center gap-1">
          {tabs.map((tab, i) => {
            const isOpen = open.includes(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isOpen}
                title={`${isOpen ? "Hide" : "Show"} ${tab.label} (Alt+${i + 1})`}
                onClick={() => toggle(tab.id)}
                className={cn(
                  "relative flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-[background-color,color,box-shadow] duration-150 active:scale-[0.97]",
                  isOpen
                    ? "bg-ledger/10 text-ink shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ledger)_35%,transparent)]"
                    : "text-ink-muted hover:bg-ink/[0.05] hover:text-ink"
                )}
              >
                {tab.icon}
                {tab.label}
                {tab.attention && (
                  <>
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-ledger"
                    />
                    <span className="sr-only">, new message</span>
                  </>
                )}
              </button>
            );
          })}
        </div>
        <span className="min-w-0 flex-1 basis-0 truncate text-right text-[12px] text-ink-faint max-md:invisible">
          {open.length === 2
            ? "Drag the divider to resize"
            : "Open a second tab to split the screen"}
        </span>
      </div>

      <div
        ref={rowRef}
        className={cn("relative flex min-h-0 flex-1", dragging && "cursor-col-resize select-none")}
      >
        {open.length === 0 && (
          <div className="flex flex-1 animate-fade-in items-center justify-center p-8 text-center">
            <p className="max-w-[40ch] text-[14px] leading-relaxed text-ink-muted">
              Everything is hidden. Pick a tab above to open it; a second one splits the screen.
            </p>
          </div>
        )}
        {tabs.map((tab) => {
          if (!mounted.has(tab.id)) return null;
          const isLeft = tab.id === left;
          const isRight = tab.id === right;
          const visible = isLeft || isRight;
          return (
            <section
              key={tab.id}
              aria-label={tab.label}
              hidden={!visible}
              className={cn(
                "min-h-0 min-w-0 flex-col overflow-hidden",
                visible && "flex animate-fade-in",
                isRight && "order-3 flex-1",
                isLeft && (right ? "order-1 shrink-0" : "order-1 flex-1")
              )}
              style={isLeft && right ? { width: `${split}%` } : undefined}
            >
              {tab.render()}
            </section>
          );
        })}
        {right && (
          // biome-ignore lint/a11y/useSemanticElements: a draggable separator has no native element
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize panes"
            aria-valuenow={split}
            aria-valuemin={25}
            aria-valuemax={75}
            onPointerDown={onDividerDown}
            onDoubleClick={resetSplit}
            onKeyDown={onDividerKey}
            className="group relative order-2 w-px shrink-0 cursor-col-resize bg-rule outline-none"
          >
            <span
              className={cn(
                "absolute inset-y-0 -left-1 w-[9px] transition-colors duration-150 group-hover:bg-ledger/20 group-focus-visible:bg-ledger/30",
                dragging && "bg-ledger/30"
              )}
            />
          </div>
        )}
      </div>
    </div>
  );
}
