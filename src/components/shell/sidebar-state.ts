"use client";

import { safeStorage } from "@/lib/ui/safe-storage";

/**
 * The sidebar's saved width and folding, applied to <html> (the pre-paint script in theme.tsx
 * reads the same key). Kept outside React so dragging doesn't re-render anything.
 */
const KEY = "fde-sim:sidebar";
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 380;
export const SIDEBAR_DEFAULT = 240;
/** Dragging narrower than this folds the sidebar. */
export const SIDEBAR_FOLD_AT = 150;

interface SidebarPrefs {
  width?: number;
  collapsed?: boolean;
  sessionExpanded?: boolean;
}

function read(): SidebarPrefs {
  try {
    return JSON.parse(safeStorage.get(KEY) ?? "{}") as SidebarPrefs;
  } catch {
    return {};
  }
}

function write(patch: SidebarPrefs) {
  safeStorage.set(KEY, JSON.stringify({ ...read(), ...patch }));
}

const inSession = () => document.querySelector("[data-wide-page]") !== null;

export function isFolded(): boolean {
  const root = document.documentElement;
  return inSession()
    ? root.dataset.sidebarSession !== "expanded"
    : root.dataset.sidebar === "collapsed";
}

/** Folds or unfolds for the current context: inside a live session or everywhere else. */
export function setFolded(folded: boolean) {
  const root = document.documentElement;
  if (inSession()) {
    if (folded) delete root.dataset.sidebarSession;
    else root.dataset.sidebarSession = "expanded";
    write({ sessionExpanded: !folded });
  } else {
    if (folded) root.dataset.sidebar = "collapsed";
    else delete root.dataset.sidebar;
    write({ collapsed: folded });
  }
}

export function setWidth(width: number, persist: boolean) {
  const clamped = Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)));
  document.documentElement.style.setProperty("--sidebar-w", `${clamped}px`);
  if (persist) write({ width: clamped });
  return clamped;
}

export function currentWidth(): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--sidebar-w");
  return Number.parseFloat(raw) || SIDEBAR_DEFAULT;
}
