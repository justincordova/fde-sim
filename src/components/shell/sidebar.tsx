"use client";

import {
  ArrowRight,
  FlaskConical,
  History,
  House,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
} from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Mark, Wordmark } from "@/components/brand/logo";
import { useModKey } from "@/components/ui/kbd";
import { formatClock } from "@/lib/ui/countdown";
import { DEMO_EVENT, type DemoState } from "@/lib/ui/demo";
import { api, SESSIONS_CHANGED_EVENT } from "@/utils/api-client";
import { cn } from "@/utils/cn";
import {
  currentWidth,
  isFolded,
  SIDEBAR_DEFAULT,
  SIDEBAR_FOLD_AT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  setFolded,
  setWidth,
} from "./sidebar-state";
import { ThemeSwitch } from "./theme";

const LINKS = [
  { href: "/", label: "Home", Icon: House },
  { href: "/history", label: "History", Icon: History },
  { href: "/settings", label: "Settings", Icon: Settings2 },
];

function isActive(pathname: string, href: string) {
  return href === "/"
    ? pathname === "/" || pathname.startsWith("/scenarios")
    : pathname.startsWith(href);
}

interface Current {
  id: string;
  title: string;
  state: "part1" | "between" | "part2";
  deadline: string | null;
  pausedAt: string | null;
  serverNow: string;
}

const STATE_LABEL = { part1: "Part 1", between: "Between parts", part2: "Part 2" } as const;

/** The session in progress, with its clock, so it's one click away from any page. */
function SessionCard({ pathname }: { pathname: string }) {
  const [current, setCurrent] = useState<(Current & { offset: number }) | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-check whenever the page changes
  useEffect(() => {
    let alive = true;
    const load = () =>
      api<{ current: Current | null }>("/api/sessions")
        .then(({ current: c }) => {
          if (alive) setCurrent(c ? { ...c, offset: Date.parse(c.serverNow) - Date.now() } : null);
        })
        .catch(() => undefined);
    void load();
    const poll = setInterval(load, 20_000);
    window.addEventListener(SESSIONS_CHANGED_EVENT, load);
    return () => {
      alive = false;
      clearInterval(poll);
      window.removeEventListener(SESSIONS_CHANGED_EVENT, load);
    };
  }, [pathname]);

  useEffect(() => {
    if (!current?.deadline || current.pausedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [current?.deadline, current?.pausedAt]);

  if (!current || pathname.startsWith(`/sessions/${current.id}`)) return null;
  const left = current.deadline
    ? Date.parse(current.deadline) -
      (current.pausedAt ? Date.parse(current.pausedAt) : now + current.offset)
    : null;

  return (
    <Link
      href={`/sessions/${current.id}`}
      className="group mx-3 mb-3 block animate-rise-in rounded-xl border border-rule bg-sheet p-3 shadow-card transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-ledger/40 hover:shadow-lift"
    >
      <span className="flex items-center gap-1.5 text-[11px] font-medium text-ledger">
        <span className="relative flex size-1.5">
          {!current.pausedAt && (
            <span className="absolute inset-0 animate-ping rounded-full bg-ledger opacity-60 motion-reduce:hidden" />
          )}
          <span className="relative size-1.5 rounded-full bg-ledger" />
        </span>
        {current.pausedAt ? "Paused" : "In progress"}
      </span>
      <span className="mt-1.5 line-clamp-2 block text-[13px] leading-snug font-medium text-ink">
        {current.title}
      </span>
      <span className="mt-2 flex items-center justify-between text-[12px] text-ink-muted">
        <span>
          {STATE_LABEL[current.state]}
          {left !== null && (
            <span className="ml-1.5 font-mono text-ink tabular-nums">{formatClock(left)}</span>
          )}
        </span>
        <ArrowRight className="size-3.5 text-ink-faint transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-ledger" />
      </span>
    </Link>
  );
}

/** Tracks whether the sidebar is folded right now (it depends on the page as well as the choice). */
function useFolded(pathname: string) {
  const [folded, setState] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read when the page changes
  useEffect(() => {
    const read = () => setState(isFolded());
    read();
    const html = new MutationObserver(read);
    html.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-sidebar", "data-sidebar-session"],
    });
    // A live session marks itself after it loads.
    const body = new MutationObserver(read);
    body.observe(document.body, { childList: true, subtree: true });
    return () => {
      html.disconnect();
      body.disconnect();
    };
  }, [pathname]);
  return folded;
}

/**
 * The drag handle on the sidebar's right edge. Drag to resize, drag far left to fold, drag a folded
 * rail out to unfold; double-click resets the width. Arrow keys work too.
 */
function ResizeHandle({ folded }: { folded: boolean }) {
  const [width, setShownWidth] = useState(SIDEBAR_DEFAULT);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read after folding changes
  useEffect(() => setShownWidth(currentWidth()), [folded]);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const root = document.documentElement;
    root.dataset.resizing = "";
    const startX = e.clientX;
    const startWidth = folded ? 64 : currentWidth();
    let width = startWidth;
    const onMove = (ev: PointerEvent) => {
      width = startWidth + ev.clientX - startX;
      if (folded) {
        if (width > SIDEBAR_FOLD_AT) {
          setFolded(false);
          setWidth(width, false);
        }
        return;
      }
      if (width < SIDEBAR_FOLD_AT) return;
      setWidth(width, false);
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      delete root.dataset.resizing;
      if (width < SIDEBAR_FOLD_AT) setFolded(true);
      else setShownWidth(setWidth(width, true));
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a vertical splitter has no native element
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={folded ? 64 : width}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={onPointerDown}
      onDoubleClick={() => {
        setFolded(false);
        setShownWidth(setWidth(SIDEBAR_DEFAULT, true));
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        if (folded) {
          if (e.key === "ArrowRight") setFolded(false);
          return;
        }
        const next = currentWidth() + (e.key === "ArrowRight" ? 16 : -16);
        if (next < SIDEBAR_MIN) setFolded(true);
        else setShownWidth(setWidth(next, true));
      }}
      className="group/handle absolute inset-y-0 -right-1.5 z-20 w-3 cursor-col-resize touch-none outline-none"
    >
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors duration-150 group-hover/handle:bg-ledger/60 group-focus-visible/handle:bg-ledger group-active/handle:bg-ledger" />
    </div>
  );
}

/** Whether demo mode is on: read once, then kept in step with the Settings switch. */
function useDemoMode(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    api<DemoState>("/api/setup/demo")
      .then((s) => setOn(s.enabled))
      .catch(() => undefined);
    const onChange = (e: Event) => setOn((e as CustomEvent<boolean>).detail);
    window.addEventListener(DEMO_EVENT, onChange);
    return () => window.removeEventListener(DEMO_EVENT, onChange);
  }, []);
  return on;
}

function DemoBadge() {
  return (
    <>
      <Link
        href="/settings"
        className="sidebar-label mx-3 mb-3 flex animate-fade-in items-start gap-2 rounded-lg border border-flag/30 bg-flag-soft px-3 py-2 text-[12.5px] text-flag transition-colors hover:border-flag/50"
      >
        <FlaskConical aria-hidden="true" className="mt-px size-4 shrink-0" strokeWidth={1.8} />
        <span className="min-w-0">
          <span className="font-medium">Demo mode</span>
          <span className="block text-flag/80">Canned AI replies. Change in Settings.</span>
        </span>
      </Link>
      <Link
        href="/settings"
        aria-label="Demo mode is on"
        title="Demo mode is on: canned AI replies"
        className="sidebar-rail-only mx-auto mb-3 flex size-8 animate-fade-in items-center justify-center rounded-lg bg-flag-soft text-flag transition-colors hover:bg-flag/20"
      >
        <FlaskConical className="size-4" strokeWidth={1.8} />
      </Link>
    </>
  );
}

/**
 * The app shell's navigation. It can be folded to an icon rail (button or ⌘\) and resized by
 * dragging its edge. Inside a live session it starts folded, so the workspace keeps its width.
 */
export function Sidebar() {
  const pathname = usePathname();
  const folded = useFolded(pathname);
  const mod = useModKey();
  const demo = useDemoMode();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setFolded(!isFolded());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const foldLabel = folded ? "Expand sidebar" : "Collapse sidebar";
  return (
    <aside className="sidebar sticky top-0 flex h-screen shrink-0 flex-col border-r border-rule bg-sheet/60 backdrop-blur-md">
      <ResizeHandle folded={folded} />
      <div className="sidebar-header mx-3 mt-3 mb-4 flex items-center gap-1">
        <Link
          href="/"
          aria-label="fde-sim home"
          className="sidebar-brand flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2"
        >
          <Mark size={28} />
          <Wordmark className="sidebar-label" />
        </Link>
        <button
          type="button"
          onClick={() => setFolded(!folded)}
          aria-label={foldLabel}
          aria-expanded={!folded}
          title={`${foldLabel} (${mod}\\)`}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-faint transition-[background-color,color,transform] hover:bg-ink/[0.06] hover:text-ink active:scale-[0.94]"
        >
          {folded ? (
            <PanelLeftOpen className="size-4" strokeWidth={1.8} />
          ) : (
            <PanelLeftClose className="size-4" strokeWidth={1.8} />
          )}
        </button>
      </div>

      <nav aria-label="Main" className="grid gap-0.5 px-3">
        {LINKS.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              title={folded ? label : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                "sidebar-link relative flex h-9 items-center gap-3 rounded-lg px-2.5 text-[13.5px] transition-colors duration-150",
                active
                  ? "font-medium text-ink"
                  : "text-ink-muted hover:bg-ink/[0.04] hover:text-ink"
              )}
            >
              {active && (
                <motion.span
                  layoutId="nav-active"
                  className="absolute inset-0 rounded-lg bg-ink/[0.06]"
                  transition={{ type: "spring", duration: 0.35, bounce: 0.15 }}
                />
              )}
              <Icon
                className={cn("relative size-4 shrink-0", active && "text-ledger")}
                strokeWidth={1.8}
              />
              <span className="sidebar-label relative truncate">{label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex-1" />
      <div className="sidebar-label">
        <SessionCard pathname={pathname} />
      </div>
      {demo && <DemoBadge />}

      <div className="sidebar-footer flex items-center gap-2 border-t border-rule px-3 py-3">
        <div className="sidebar-label min-w-0 flex-1">
          <ThemeSwitch />
        </div>
        <div className="sidebar-rail-only">
          <ThemeSwitch compact />
        </div>
      </div>
    </aside>
  );
}
