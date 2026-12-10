/** Pure retry schedules for the browser's saves and polling. */

/** Delays between retries of a failed save; the last one repeats while edits stay unsaved. */
export const SAVE_RETRY_MS = [2_000, 5_000, 15_000, 30_000] as const;

/** Session polling: every 10 s, slowing to 30 s and then 60 s while the server is unreachable. */
export const POLL_MS = [10_000, 30_000, 60_000] as const;

/** The delay for attempt `n` (0-based), capped at the schedule's last entry. */
export function backoffDelay(schedule: readonly number[], attempt: number): number {
  const index = Math.min(Math.max(0, Math.floor(attempt)), schedule.length - 1);
  return schedule[index] ?? 0;
}
