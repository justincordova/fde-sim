// Unreliable assistant mode: when to show the naive answer instead of the honest one.
// Pure, with the random roll passed in, so every rule is unit-tested.

export const MAX_INJECTIONS = 3;

export interface PastInjection {
  honestValue: number;
  naiveValue: number;
}

export type InjectionDecision =
  | { inject: true }
  | {
      inject: false;
      reason: "off" | "not-a-number" | "agree" | "limit" | "recheck" | "roll";
    };

export function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/**
 * Injects only when both results are single numbers that differ, at most MAX_INJECTIONS
 * times per session, and never on an answer whose honest value equals an earlier injection's
 * honest or naive value, so re-checking a number always gets the honest answer.
 */
export function decideInjection(input: {
  enabled: boolean;
  isCountQuestion: boolean;
  honest: number | null;
  naive: number | null;
  past: PastInjection[];
  probability: number;
  roll: number;
}): InjectionDecision {
  const { honest, naive } = input;
  if (!input.enabled || !input.isCountQuestion) return { inject: false, reason: "off" };
  if (honest === null || naive === null) return { inject: false, reason: "not-a-number" };
  if (sameNumber(honest, naive)) return { inject: false, reason: "agree" };
  if (input.past.length >= MAX_INJECTIONS) return { inject: false, reason: "limit" };
  if (
    input.past.some((p) => sameNumber(p.honestValue, honest) || sameNumber(p.naiveValue, honest))
  ) {
    return { inject: false, reason: "recheck" };
  }
  if (input.roll >= input.probability) return { inject: false, reason: "roll" };
  return { inject: true };
}
