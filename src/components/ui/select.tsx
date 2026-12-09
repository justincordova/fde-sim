"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "@/utils/cn";

export interface SelectOption<T extends string> {
  value: T;
  label: ReactNode;
  /** A second, quieter line under the label. */
  description?: ReactNode;
  /** Short text on the right, e.g. "not ready". */
  hint?: ReactNode;
  disabled?: boolean;
}

/** Closes on a click outside the given elements. */
export function useDismiss(
  open: boolean,
  close: () => void,
  refs: Array<{ current: HTMLElement | null }>
) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (refs.every((r) => !r.current?.contains(e.target as Node))) close();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close, refs]);
}

/** The floating panel under a trigger: grows from its top edge, quick in, quicker out. */
export function PopoverPanel({
  open,
  children,
  className,
  align = "start",
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
  align?: "start" | "end";
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: -4 }}
          animate={{
            opacity: 1,
            scale: 1,
            y: 0,
            transition: { duration: 0.16, ease: [0.23, 1, 0.32, 1] },
          }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.1 } }}
          style={{ transformOrigin: align === "start" ? "top left" : "top right" }}
          className={cn(
            "absolute top-[calc(100%+6px)] z-40 min-w-full overflow-hidden rounded-lg border border-rule bg-sheet shadow-float",
            align === "start" ? "left-0" : "right-0",
            className
          )}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export const triggerClass =
  "field flex h-8 w-full items-center gap-2 px-2.5 text-left text-[13.5px] disabled:cursor-not-allowed";

/**
 * A dropdown that looks like the rest of the app instead of the browser's. Keyboard: arrows to
 * move, Enter to pick, Escape to close, and typing jumps to a matching option.
 */
export function Select<T extends string>({
  value,
  onChange,
  options,
  label,
  placeholder = "Choose…",
  disabled = false,
  className,
  panelClassName,
  renderValue,
}: {
  value: T | null;
  onChange: (value: T) => void;
  options: Array<SelectOption<T>>;
  /** Accessible name for the control. */
  label: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  panelClassName?: string;
  renderValue?: (option: SelectOption<T>) => ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const selected = options.find((o) => o.value === value) ?? null;

  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, [wrapRef]);

  const openList = () => {
    if (disabled) return;
    const index = Math.max(
      0,
      options.findIndex((o) => o.value === value)
    );
    setActive(index);
    setOpen(true);
  };

  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const pick = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const move = (from: number, step: number) => {
    for (let i = 1; i <= options.length; i++) {
      const next = (from + step * i + options.length * 2) % options.length;
      if (!options[next]?.disabled) return next;
    }
    return from;
  };

  const onListKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") setActive((a) => move(a, 1));
    else if (e.key === "ArrowUp") setActive((a) => move(a, -1));
    else if (e.key === "Home") setActive(move(-1, 1));
    else if (e.key === "End") setActive(move(options.length, -1));
    else if (e.key === "Enter" || e.key === " ") pick(active);
    else if (e.key === "Escape") {
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "Tab") setOpen(false);
    else if (e.key.length === 1) {
      const now = Date.now();
      typed.current = {
        text: (now - typed.current.at < 600 ? typed.current.text : "") + e.key.toLowerCase(),
        at: now,
      };
      const match = options.findIndex(
        (o) => !o.disabled && String(o.value).toLowerCase().startsWith(typed.current.text)
      );
      if (match >= 0) setActive(match);
      return;
    } else return;
    e.preventDefault();
  };

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={label}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
            e.preventDefault();
            openList();
          }
        }}
        className={triggerClass}
      >
        <span className={cn("min-w-0 flex-1 truncate", !selected && "text-ink-faint")}>
          {selected ? (renderValue ? renderValue(selected) : selected.label) : placeholder}
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-ink-faint" strokeWidth={2} />
      </button>
      <PopoverPanel open={open} className={cn("w-max max-w-[360px]", panelClassName)}>
        <div
          ref={listRef}
          id={`${id}-list`}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={`${id}-opt-${active}`}
          onKeyDown={onListKey}
          className="max-h-72 overflow-y-auto p-1 outline-none"
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the listbox handles the keyboard
              <div
                key={option.value}
                tabIndex={-1}
                id={`${id}-opt-${index}`}
                data-index={index}
                role="option"
                aria-selected={isSelected}
                aria-disabled={option.disabled || undefined}
                onPointerMove={() => !option.disabled && setActive(index)}
                onClick={() => pick(index)}
                className={cn(
                  "flex cursor-default items-start gap-2 rounded-md px-2.5 py-1.5 text-[13.5px]",
                  index === active && !option.disabled && "bg-ink/[0.06]",
                  option.disabled && "opacity-50"
                )}
              >
                <Check
                  className={cn(
                    "mt-[3px] size-3.5 shrink-0 text-ledger",
                    !isSelected && "invisible"
                  )}
                  strokeWidth={2.4}
                />
                <span className="min-w-0 flex-1">
                  <span className="block">{option.label}</span>
                  {option.description && (
                    <span className="block text-[12px] leading-snug text-ink-muted">
                      {option.description}
                    </span>
                  )}
                </span>
                {option.hint && (
                  <span className="mt-px shrink-0 text-[11.5px] text-ink-faint">{option.hint}</span>
                )}
              </div>
            );
          })}
        </div>
      </PopoverPanel>
    </div>
  );
}
