"use client";

import { useEffect, useState } from "react";
import { cn } from "@/utils/cn";

/** "⌘" on Apple platforms, "Ctrl" elsewhere. Starts as "⌘" and corrects itself after mount. */
export function useModKey(): string {
  const [mod, setMod] = useState("⌘");
  useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) setMod("Ctrl");
  }, []);
  return mod;
}

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-rule bg-paper px-1 font-sans text-[11.5px] font-medium text-ink-muted",
        className
      )}
    >
      {children}
    </kbd>
  );
}
