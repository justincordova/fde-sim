"use client";

import { ArrowRight, History, House, Settings2 } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Mark, Wordmark } from "@/components/brand/logo";
import { formatClock } from "@/lib/ui/countdown";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";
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
  step: number;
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
    return () => {
      alive = false;
      clearInterval(poll);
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

/**
 * The app shell's navigation. Inside a live session (a page marked `data-wide-page`) it narrows to
 * an icon rail through CSS in globals.css, so the workspace keeps its width.
 */
export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="sidebar sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-rule bg-sheet/60 backdrop-blur-md">
      <Link
        href="/"
        aria-label="fde-sim home"
        className="sidebar-brand mx-3 mt-3 mb-4 flex h-11 items-center gap-2.5 rounded-lg px-2"
      >
        <Mark size={28} />
        <Wordmark className="sidebar-label" />
      </Link>

      <nav aria-label="Main" className="grid gap-0.5 px-3">
        {LINKS.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              title={label}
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
                  className="absolute inset-0 rounded-lg bg-ink/[0.06] ring-1 ring-rule"
                  transition={{ type: "spring", duration: 0.35, bounce: 0.15 }}
                />
              )}
              <Icon
                className={cn("relative size-4 shrink-0", active && "text-ledger")}
                strokeWidth={1.8}
              />
              <span className="sidebar-label relative">{label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex-1" />
      <div className="sidebar-label">
        <SessionCard pathname={pathname} />
      </div>

      <div className="sidebar-footer flex items-center gap-2 border-t border-rule px-3 py-3">
        <div className="sidebar-label flex-1">
          <ThemeSwitch />
        </div>
        <div className="sidebar-compact hidden">
          <ThemeSwitch compact />
        </div>
      </div>
    </aside>
  );
}
