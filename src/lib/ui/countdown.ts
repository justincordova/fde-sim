/** Pure countdown rules: formatting, and when the clock turns amber and then red. */

export type CountdownTone = "calm" | "warn" | "danger";

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Thresholds scale with the part's length, so a 15-minute part doesn't spend a third of its
 * time amber: amber at 20% left (between 1 and 5 minutes), red at 5% (between 30 s and 1 min).
 */
export function thresholds(limitMs: number | null): { warn: number; danger: number } {
  const limit = limitMs ?? 30 * 60_000;
  return {
    warn: clamp(limit * 0.2, 60_000, 5 * 60_000),
    danger: clamp(limit * 0.05, 30_000, 60_000),
  };
}

export function countdownTone(leftMs: number, limitMs: number | null): CountdownTone {
  const { warn, danger } = thresholds(limitMs);
  if (leftMs <= danger) return "danger";
  if (leftMs <= warn) return "warn";
  return "calm";
}

/** "3 minutes", "1 minute", "45 seconds": for screen reader announcements at each threshold. */
export function spokenDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}
