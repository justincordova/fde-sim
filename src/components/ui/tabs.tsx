"use client";

import { type ReactNode, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/utils/cn";

export interface TabItem<T extends string> {
  id: T;
  label: ReactNode;
  mono?: boolean;
}

/**
 * An underlined tab list with arrow-key navigation. The underline glides to the selected tab;
 * the panel itself switches instantly, since tabs are switched often.
 */
export function Tabs<T extends string>({
  label,
  items,
  value,
  onChange,
  className,
  children,
}: {
  label: string;
  items: Array<TabItem<T>>;
  value: T | null;
  onChange: (id: T) => void;
  className?: string;
  children: ReactNode;
}) {
  const base = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ x: number; width: number; animate: boolean } | null>(null);

  const measure = useCallback(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !active) return setBar(null);
    setBar((prev) => ({
      x: active.offsetLeft,
      width: active.offsetWidth,
      animate: prev !== null,
    }));
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the selection or labels change
  useLayoutEffect(() => {
    measure();
  }, [value, items.length, measure]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(list);
    return () => observer.disconnect();
  }, [measure]);

  const focusTab = (index: number) => {
    const item = items[(index + items.length) % items.length];
    if (!item) return;
    onChange(item.id);
    listRef.current?.querySelector<HTMLElement>(`[data-tab="${item.id}"]`)?.focus();
  };

  const current = items.findIndex((t) => t.id === value);

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        className="relative flex shrink-0 gap-1 overflow-x-auto border-b border-rule [scrollbar-width:none]"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") focusTab(current + 1);
          else if (e.key === "ArrowLeft") focusTab(current - 1);
          else if (e.key === "Home") focusTab(0);
          else if (e.key === "End") focusTab(items.length - 1);
          else return;
          e.preventDefault();
        }}
      >
        {items.map((t) => {
          const selected = t.id === value;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              data-tab={t.id}
              id={`${base}-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`${base}-panel`}
              tabIndex={selected || (value === null && t === items[0]) ? 0 : -1}
              onClick={() => onChange(t.id)}
              className={cn(
                "relative flex shrink-0 items-center gap-1.5 rounded-t-md px-3 py-2 text-[13px] whitespace-nowrap transition-colors duration-100 focus-visible:shadow-[inset_0_0_0_2px_var(--color-ledger)]",
                t.mono && "font-mono text-[12.5px]",
                selected ? "font-medium text-ink" : "text-ink-muted hover:text-ink"
              )}
            >
              {t.label}
            </button>
          );
        })}
        {bar && (
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-full bg-ledger",
              bar.animate && "transition-[transform,width] duration-200 ease-[var(--ease-out)]"
            )}
            style={{ width: bar.width, transform: `translateX(${bar.x}px)` }}
          />
        )}
      </div>
      <div
        role="tabpanel"
        id={`${base}-panel`}
        aria-labelledby={value ? `${base}-tab-${value}` : undefined}
        className="min-h-0 flex-1"
      >
        {children}
      </div>
    </div>
  );
}
