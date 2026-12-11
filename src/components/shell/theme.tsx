"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { safeStorage } from "@/lib/ui/safe-storage";
import { cn } from "@/utils/cn";

export type ThemeChoice = "light" | "dark" | "system";
const KEY = "fde-sim:theme";
/** Fired on window when the choice changes, so every switch on the page shows it. */
const THEME_EVENT = "fde-sim:theme-change";

/**
 * Runs in <head> before paint, so the page never flashes the wrong theme or sidebar width. Kept tiny and
 * dependency-free because it's inlined as a string.
 */
export const THEME_SCRIPT = `(function(){try{var r=document.documentElement;var c=localStorage.getItem("${KEY}")||"system";var d=c==="dark"||(c==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);r.dataset.theme=d?"dark":"light";var s=JSON.parse(localStorage.getItem("fde-sim:sidebar")||"{}");if(s.width)r.style.setProperty("--sidebar-w",s.width+"px");if(s.collapsed)r.dataset.sidebar="collapsed";if(s.sessionExpanded)r.dataset.sidebarSession="expanded"}catch(e){}})();`;

function apply(choice: ThemeChoice) {
  const dark =
    choice === "dark" ||
    (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  // Swapped instantly, with transitions off for a frame, so nothing animates and no click is
  // swallowed by a page-wide cross-fade.
  const root = document.documentElement;
  root.dataset.themeSwitching = "";
  root.dataset.theme = dark ? "dark" : "light";
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      delete root.dataset.themeSwitching;
    })
  );
}

/** The theme actually showing ("light" or "dark"), kept current as it changes. */
export function useResolvedTheme(): "light" | "dark" {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setTheme(root.dataset.theme === "dark" ? "dark" : "light");
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

const OPTIONS: Array<{ id: ThemeChoice; label: string; Icon: typeof Sun }> = [
  { id: "light", label: "Light", Icon: Sun },
  { id: "dark", label: "Dark", Icon: Moon },
  { id: "system", label: "System", Icon: Monitor },
];

/** A three-way segmented control. `compact` shows only the active option's icon, as a cycle button. */
export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const [choice, setChoice] = useState<ThemeChoice>("system");

  useEffect(() => {
    const read = () => setChoice((safeStorage.get(KEY) as ThemeChoice | null) ?? "system");
    read();
    window.addEventListener(THEME_EVENT, read);
    return () => window.removeEventListener(THEME_EVENT, read);
  }, []);

  useEffect(() => {
    if (choice !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => apply("system");
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [choice]);

  const pick = (next: ThemeChoice) => {
    setChoice(next);
    safeStorage.set(KEY, next);
    apply(next);
    window.dispatchEvent(new Event(THEME_EVENT));
  };

  if (compact) {
    const index = OPTIONS.findIndex((o) => o.id === choice);
    const current = OPTIONS[index] ?? OPTIONS[2];
    const next = OPTIONS[(index + 1) % OPTIONS.length] ?? OPTIONS[0];
    if (!current || !next) return null;
    return (
      <button
        type="button"
        onClick={() => pick(next.id)}
        title={`Theme: ${current.label}. Switch to ${next.label.toLowerCase()}.`}
        aria-label={`Theme: ${current.label}. Switch to ${next.label.toLowerCase()}.`}
        className="flex size-9 items-center justify-center rounded-lg text-ink-muted transition-[background-color,color,transform] hover:bg-ink/[0.06] hover:text-ink active:scale-[0.94]"
      >
        <current.Icon className="size-4" strokeWidth={1.8} />
      </button>
    );
  }

  return (
    <fieldset className="flex rounded-lg bg-[var(--track)] p-0.5">
      <legend className="sr-only">Theme</legend>
      {OPTIONS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={choice === id}
          title={label}
          onClick={() => pick(id)}
          className={cn(
            "flex h-7 flex-1 items-center justify-center rounded-md transition-[background-color,color,box-shadow] duration-150",
            choice === id
              ? "bg-[var(--raised)] text-ink shadow-[0_1px_2px_rgb(var(--shadow-tint)/0.12),0_0_0_1px_var(--raised-edge)]"
              : "text-ink-faint hover:text-ink"
          )}
        >
          <Icon className="size-3.5" strokeWidth={1.9} />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </fieldset>
  );
}
