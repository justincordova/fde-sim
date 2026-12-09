/**
 * Which tabs are open in a session workspace. At most two show at once: the first fills the
 * screen, a second splits it on the right, and a third replaces the right pane.
 */
export const MAX_PANES = 2;
export const SPLIT_MIN = 25;
export const SPLIT_MAX = 75;
export const SPLIT_DEFAULT = 50;

export function toggleTab(open: readonly string[], id: string): string[] {
  if (open.includes(id)) return open.filter((t) => t !== id);
  if (open.length < MAX_PANES) return [...open, id];
  return [...open.slice(0, MAX_PANES - 1), id];
}

export function clampSplit(percent: number): number {
  if (!Number.isFinite(percent)) return SPLIT_DEFAULT;
  return Math.round(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, percent)) * 10) / 10;
}

/** Keeps only known tabs, without duplicates, and at most two. */
export function sanitizeOpen(value: unknown, known: readonly string[]): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const v of value) {
    if (typeof v === "string" && known.includes(v) && !out.includes(v)) out.push(v);
  }
  return out.slice(0, MAX_PANES);
}
