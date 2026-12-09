"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/utils/cn";

const LINKS = [
  { href: "/", label: "Practice" },
  { href: "/history", label: "History" },
  { href: "/settings", label: "Settings" },
];

function isActive(pathname: string, href: string) {
  return href === "/"
    ? pathname === "/" || pathname.startsWith("/scenarios")
    : pathname.startsWith(href);
}

export function AppHeader() {
  const pathname = usePathname();
  return (
    <header className="border-b border-rule bg-sheet">
      {/* Wider when a live session is on the page, to line up with its workspace (globals.css). */}
      <div className="app-header-inner mx-auto flex h-14 max-w-[1180px] items-center gap-10 px-8">
        <Link href="/" className="font-mono text-[15px] font-medium tracking-tight text-ink">
          fde-sim
        </Link>
        <nav aria-label="Main" className="flex h-full items-stretch gap-7">
          {LINKS.map((link) => {
            const active = isActive(pathname, link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center border-b-2 pt-0.5 text-[14px] transition-colors duration-100",
                  active
                    ? "border-ledger font-medium text-ink"
                    : "border-transparent text-ink-muted hover:text-ink"
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
