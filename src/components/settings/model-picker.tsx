"use client";

import { Check, ChevronsUpDown, Search } from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { PopoverPanel, triggerClass, useDismiss } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { ProviderId } from "@/constants/roles";
import type { ModelList, ModelOption } from "@/lib/setup/models";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";

/** One request per provider per page load; every row's picker shares it. */
const lists = new Map<ProviderId, Promise<ModelList>>();
function loadModels(provider: ProviderId) {
  let list = lists.get(provider);
  if (!list) {
    list = api<ModelList>(`/api/setup/models?provider=${provider}`);
    list.catch(() => lists.delete(provider));
    lists.set(provider, list);
  }
  return list;
}

/**
 * Picks a model from what the provider offers, with search. A name that isn't listed can still
 * be used: type it and choose "Use …".
 */
export function ModelPicker({
  provider,
  value,
  onChange,
  label,
  invalid,
}: {
  provider: ProviderId;
  value: string;
  onChange: (model: string) => void;
  label: string;
  invalid: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [list, setList] = useState<ModelList | null>(null);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, [wrapRef]);

  useEffect(() => {
    let alive = true;
    setList(null);
    loadModels(provider)
      .then((l) => alive && setList(l))
      .catch(() => alive && setList({ models: [], live: false }));
    return () => {
      alive = false;
    };
  }, [provider]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const q = query.trim().toLowerCase();
  const matches = (list?.models ?? []).filter(
    (m) => q === "" || m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q)
  );
  const custom = q !== "" && !matches.some((m) => m.id.toLowerCase() === q) ? query.trim() : null;
  const rows: Array<ModelOption | { id: string; custom: true }> = [
    ...matches,
    ...(custom ? [{ id: custom, custom: true as const }] : []),
  ];
  const current = list?.models.find((m) => m.id === value);

  const pick = (model: string) => {
    onChange(model);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") setActive((a) => Math.min(rows.length - 1, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Enter") {
      const row = rows[active];
      if (row) pick(row.id);
    } else if (e.key === "Escape") {
      setOpen(false);
      triggerRef.current?.focus();
    } else return;
    e.preventDefault();
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        aria-invalid={invalid}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={triggerClass}
      >
        <span className="min-w-0 flex-1 truncate">
          <span className="font-mono text-[12.5px]">{value || "Choose a model"}</span>
          {current && current.label !== current.id && (
            <span className="ml-2 text-[12px] text-ink-faint">{current.label}</span>
          )}
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-ink-faint" strokeWidth={2} />
      </button>
      <PopoverPanel open={open} className="w-[300px]">
        <div className="flex items-center gap-2 border-b border-rule px-2.5">
          <Search className="size-3.5 shrink-0 text-ink-faint" strokeWidth={2} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
            placeholder="Search or type a model name"
            spellCheck={false}
            role="combobox"
            aria-expanded
            aria-controls={`${id}-list`}
            aria-activedescendant={rows[active] ? `${id}-${active}` : undefined}
            className="h-9 w-full bg-transparent text-[13px] outline-none placeholder:text-ink-faint focus-visible:shadow-none"
          />
        </div>
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className="max-h-64 overflow-y-auto p-1"
        >
          {!list && (
            <div className="grid gap-2 p-2">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3.5 w-1/2" />
              <Skeleton className="h-3.5 w-2/3" />
            </div>
          )}
          {list && rows.length === 0 && (
            <p className="px-2.5 py-2 text-[12.5px] text-ink-muted">
              No models listed. Type a name.
            </p>
          )}
          {rows.map((row, index) => {
            const isCustom = "custom" in row;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the search box handles the keyboard
              <div
                key={`${isCustom ? "custom:" : ""}${row.id}`}
                id={`${id}-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={row.id === value}
                onPointerMove={() => setActive(index)}
                onClick={() => pick(row.id)}
                className={cn(
                  "flex cursor-default items-start gap-2 rounded-md px-2.5 py-1.5",
                  index === active && "bg-ink/[0.06]"
                )}
              >
                <Check
                  className={cn(
                    "mt-[3px] size-3.5 shrink-0 text-ledger",
                    row.id !== value && "invisible"
                  )}
                  strokeWidth={2.4}
                />
                {isCustom ? (
                  <span className="text-[13px]">
                    Use <span className="font-mono text-[12.5px]">{row.id}</span>
                  </span>
                ) : (
                  <span className="min-w-0">
                    <span className="block font-mono text-[12.5px]">{row.id}</span>
                    {(row.label !== row.id || row.note) && (
                      <span className="block text-[12px] leading-snug text-ink-muted">
                        {row.label !== row.id ? row.label : ""}
                        {row.label !== row.id && row.note ? ". " : ""}
                        {row.note}
                      </span>
                    )}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {list?.live && (
          <p className="border-t border-rule px-3 py-1.5 text-[11.5px] text-ink-faint">
            Listed by the provider for your key
          </p>
        )}
      </PopoverPanel>
    </div>
  );
}
