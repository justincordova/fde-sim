/**
 * Which tabs are open in a session workspace. At most two show at once: the first fills the
 * screen, a second splits it on the right, and a third replaces the right pane.
 */
export const MAX_PANES = 2;
export const SPLIT_MIN = 25;
export const SPLIT_MAX = 75;
export const SPLIT_DEFAULT = 50;

/**
 * `pinnedLeft` (the Files panel) always takes the left pane when it's open, so the brief and data
 * stay put while the other panels swap on the right.
 */
export function toggleTab(open: readonly string[], id: string, pinnedLeft?: string): string[] {
  if (open.includes(id)) return open.filter((t) => t !== id);
  if (pinnedLeft !== undefined) {
    // Opening Files: it goes left, and the most recent other panel stays on the right.
    if (id === pinnedLeft) return open.length > 0 ? [id, open.at(-1) as string] : [id];
    if (open.includes(pinnedLeft)) return [pinnedLeft, id];
  }
  if (open.length < MAX_PANES) return [...open, id];
  return [...open.slice(0, MAX_PANES - 1), id];
}

export function clampSplit(percent: number): number {
  if (!Number.isFinite(percent)) return SPLIT_DEFAULT;
  return Math.round(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, percent)) * 10) / 10;
}

/** Keeps only known tabs, without duplicates, and at most two, with `pinnedLeft` first. */
export function sanitizeOpen(
  value: unknown,
  known: readonly string[],
  pinnedLeft?: string
): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const v of value) {
    if (typeof v === "string" && known.includes(v) && !out.includes(v)) out.push(v);
  }
  const kept = out.slice(0, MAX_PANES);
  if (pinnedLeft !== undefined && kept.includes(pinnedLeft))
    return [pinnedLeft, ...kept.filter((t) => t !== pinnedLeft)];
  return kept;
}

/**
 * Where the divider starts for a pair: each tab's share of the width follows its weight, so the
 * code editor gets the larger share whichever side it's on.
 */
export function defaultSplitFor(leftWeight = 1, rightWeight = 1): number {
  return clampSplit((leftWeight / (leftWeight + rightWeight)) * 100);
}

/** Each pair of tabs remembers its own divider position, by side. */
export function splitStorageKey(storageKey: string, left: string, right: string): string {
  return `${storageKey}:split:${left}|${right}`;
}
