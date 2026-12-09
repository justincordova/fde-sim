/** Pure rules for the toast stack, kept apart from React so they can be unit-tested. */

export type ToastKind = "success" | "error" | "info" | "loading";

export interface ToastInput {
  kind: ToastKind;
  title: string;
  description?: string;
  /**
   * Toasts with the same key replace each other in place, so "Re-grading…" can turn into
   * "Re-graded" and a repeated error doesn't stack up.
   */
  key?: string;
  /** Milliseconds on screen; defaults by kind. `null` stays until dismissed or replaced. */
  duration?: number | null;
}

export interface Toast {
  id: string;
  key: string;
  kind: ToastKind;
  title: string;
  description: string | null;
  /** Milliseconds on screen, or null to stay. */
  duration: number | null;
  /** Bumped when a keyed toast is replaced, so its timer restarts. */
  version: number;
}

/** Errors stay long enough to read; confirmations get out of the way. */
export const DEFAULT_DURATIONS: Record<ToastKind, number | null> = {
  success: 3000,
  info: 4000,
  error: 7000,
  loading: null,
};

/** More than this and older toasts drop off, so the stack never gets noisy. */
export const MAX_TOASTS = 3;

export function addToast(toasts: Toast[], input: ToastInput, id: string): Toast[] {
  const key = input.key ?? id;
  const duration = input.duration === undefined ? DEFAULT_DURATIONS[input.kind] : input.duration;
  const existing = toasts.find((t) => t.key === key);
  if (existing) {
    const replaced: Toast = {
      ...existing,
      kind: input.kind,
      title: input.title,
      description: input.description ?? null,
      duration,
      version: existing.version + 1,
    };
    return toasts.map((t) => (t === existing ? replaced : t));
  }
  const next: Toast = {
    id,
    key,
    kind: input.kind,
    title: input.title,
    description: input.description ?? null,
    duration,
    version: 0,
  };
  const all = [...toasts, next];
  while (all.length > MAX_TOASTS) {
    // Drop the oldest toast that isn't an error or still loading; if every one is, the oldest.
    const index = all.findIndex((t) => t.kind !== "error" && t.kind !== "loading" && t !== next);
    all.splice(index === -1 ? 0 : index, 1);
  }
  return all;
}

export function dismissToast(toasts: Toast[], idOrKey: string): Toast[] {
  return toasts.filter((t) => t.id !== idOrKey && t.key !== idOrKey);
}
