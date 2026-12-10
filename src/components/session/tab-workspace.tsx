"use client";

import { X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { safeStorage } from "@/lib/ui/safe-storage";
import {
  clampSplit,
  defaultSplitFor,
  sanitizeOpen,
  splitStorageKey,
  toggleTab,
} from "@/lib/ui/tab-layout";
import { cn } from "@/utils/cn";

export interface WorkspaceTab {
  id: string;
  label: string;
  /** Share of the width when split with another tab (default 1). */
  weight?: number;
  /** Shows a dot on the tab, e.g. an unread client message. */
  attention?: boolean;
  render: () => ReactNode;
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(safeStorage.get(key) ?? "null");
  } catch {
    return null;
  }
}

/** A pane's slim title bar: what it is, its shortcut, and a way to close it. */
function PaneHeader({
  tab,
  index,
  onClose,
}: {
  tab: WorkspaceTab;
  index: number;
  onClose: () => void;
}) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-rule bg-sheet-2/40 pr-1.5 pl-3">
      <span className="truncate text-[12.5px] font-medium text-ink">{tab.label}</span>
      <span className="font-mono text-[10.5px] text-ink-faint">⌥{index + 1}</span>
      <span className="flex-1" />
      <button
        type="button"
        onClick={onClose}
        aria-label={`Close ${tab.label}`}
        title={`Close ${tab.label}`}
        className="flex size-6 items-center justify-center rounded text-ink-faint transition-colors hover:bg-ink/[0.07] hover:text-ink"
      >
        <X className="size-3.5" strokeWidth={2} />
      </button>
    </div>
  );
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
  onOpenChange,
}: {
  tabs: WorkspaceTab[];
  /** Where the open tabs are remembered, per session and part. */
  storageKey: string;
  defaultOpen: string[];
  onOpenChange?: (open: string[]) => void;
}) {
  const ids = tabs.map((t) => t.id);
  const [open, setOpen] = useState<string[]>(defaultOpen);
  const openRef = useRef(open);
  openRef.current = open;
  const [mounted, setMounted] = useState<Set<string>>(() => new Set(defaultOpen));
  const [dragging, setDragging] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const idsKey = ids.join(",");

  const [left, right] = open;
  const weight = (id: string | undefined) => tabs.find((t) => t.id === id)?.weight ?? 1;
  const pairDefault = defaultSplitFor(weight(left), weight(right));
  const pairKey = left && right ? splitStorageKey(storageKey, left, right) : null;
  // Saved positions per pair, read once from storage and kept in step with drags.
  const [splits, setSplits] = useState<Record<string, number>>({});
  const split = pairKey ? (splits[pairKey] ?? pairDefault) : pairDefault;

  useEffect(() => {
    const known = idsKey.split(",");
    const saved = sanitizeOpen(readJson(storageKey), known);
    if (saved) {
      setOpen(saved);
      setMounted((m) => new Set([...m, ...saved]));
    }
  }, [storageKey, idsKey]);

  useEffect(() => {
    if (!pairKey || pairKey in splits) return;
    const saved = readJson(pairKey);
    if (typeof saved === "number") setSplits((s) => ({ ...s, [pairKey]: clampSplit(saved) }));
  }, [pairKey, splits]);

  const saveSplit = (value: number, persist: boolean) => {
    if (!pairKey) return;
    setSplits((s) => ({ ...s, [pairKey]: value }));
    if (persist) safeStorage.set(pairKey, JSON.stringify(value));
  };

  const toggle = useCallback(
    (id: string) => {
      // Computed from a ref rather than inside the updater, so the write isn't a side effect of
      // rendering.
      const next = toggleTab(openRef.current, id);
      openRef.current = next;
      setOpen(next);
      safeStorage.set(storageKey, JSON.stringify(next));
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
      saveSplit(last, false);
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      setDragging(false);
      saveSplit(last, true);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };

  const onDividerKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = split - step;
    else if (e.key === "ArrowRight") next = split + step;
    // The ARIA separator pattern: Home and End go to the limits; Enter restores the default.
    else if (e.key === "Home") next = 25;
    else if (e.key === "End") next = 75;
    else if (e.key === "Enter") next = pairDefault;
    if (next === null) return;
    e.preventDefault();
    saveSplit(clampSplit(next), true);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-center border-b border-rule bg-sheet">
        <div
          role="toolbar"
          aria-label="Workspace panels"
          className="flex items-center gap-0.5 rounded-[10px] bg-[var(--track)] p-[3px] shadow-[inset_0_1px_2px_rgb(var(--shadow-tint)/0.12),inset_0_0_0_1px_var(--rule)]"
        >
          {tabs.map((tab, i) => {
            const isOpen = open.includes(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isOpen}
                aria-keyshortcuts={`Alt+${i + 1}`}
                title={`${isOpen ? "Hide" : "Show"} ${tab.label} (⌥${i + 1})`}
                onClick={() => toggle(tab.id)}
                className={cn(
                  "relative flex h-7 items-center gap-2 rounded-[7px] pr-3 pl-2.5 text-[13px] transition-[background-color,color,box-shadow] duration-200 ease-[var(--ease-out)]",
                  isOpen
                    ? "bg-[var(--raised)] font-medium text-ink shadow-[0_1px_3px_rgb(var(--shadow-tint)/0.14),0_0_0_1px_var(--raised-edge)]"
                    : "text-ink-muted hover:text-ink"
                )}
              >
                {/* The open marker: a brand dot that scales in; its space is kept when closed. */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full bg-ledger transition-[transform,opacity] duration-200 ease-[var(--ease-out)]",
                    isOpen ? "scale-100 opacity-100" : "scale-0 opacity-0"
                  )}
                />
                {tab.label}
                {tab.attention && (
                  <>
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-flag" />
                    <span className="sr-only">, new message</span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div
        ref={rowRef}
        className={cn("relative flex min-h-0 flex-1", dragging && "cursor-col-resize select-none")}
      >
        {open.length === 0 && (
          <div className="flex flex-1 animate-fade-in items-center justify-center p-8 text-center">
            <p className="max-w-[40ch] text-[14px] leading-relaxed text-ink-muted">
              No panels open. Pick one above; a second one splits the screen.
            </p>
          </div>
        )}
        {tabs.map((tab, i) => {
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
                isRight && "order-3 flex-1 basis-0",
                isLeft && (right ? "order-1 shrink-0 grow-0" : "order-1 flex-1")
              )}
              style={isLeft && right ? { width: `${split}%` } : undefined}
            >
              <PaneHeader tab={tab} index={i} onClose={() => toggle(tab.id)} />
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">{tab.render()}</div>
            </section>
          );
        })}
        {right && (
          // biome-ignore lint/a11y/useSemanticElements: a draggable separator has no native element
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize panels"
            aria-valuenow={split}
            aria-valuemin={25}
            aria-valuemax={75}
            aria-valuetext={`Left panel ${Math.round(split)}% wide`}
            title="Drag to resize, double-click or Enter to reset"
            onPointerDown={onDividerDown}
            onDoubleClick={() => saveSplit(pairDefault, true)}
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
