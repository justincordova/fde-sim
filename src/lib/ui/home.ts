// Pure rules for Home: how scenarios are grouped, and which one to suggest next.

import type { ScenarioTrack } from "@/lib/scenarios/schema";

interface TrackedScenario {
  id: string;
  /** Null when the scenario can't be loaded; it's listed with the assessments. */
  track: ScenarioTrack | null;
  status: { playable: boolean };
}

/** Practice warm-ups and full-length assessments, each in the order given. */
export function groupByTrack<T extends TrackedScenario>(
  scenarios: T[]
): { practice: T[]; assessment: T[] } {
  return {
    practice: scenarios.filter((s) => s.track === "practice"),
    assessment: scenarios.filter((s) => s.track !== "practice"),
  };
}

/**
 * The scenario to suggest next. Someone who has never finished a session starts with a
 * practice warm-up; after that it's the playable scenario finished the fewest times, the
 * first in list order on a tie. `finishedPlays` counts finished sessions per scenario id.
 */
export function pickNextScenario<T extends TrackedScenario>(
  scenarios: T[],
  finishedPlays: Record<string, number>
): T | null {
  const playable = scenarios.filter((s) => s.status.playable);
  const plays = (id: string) => finishedPlays[id] ?? 0;
  const finishedAny = Object.values(finishedPlays).some((n) => n > 0);
  if (!finishedAny) {
    const warmUp = playable.find((s) => s.track === "practice");
    if (warmUp) return warmUp;
  }
  return [...playable].sort((a, b) => plays(a.id) - plays(b.id))[0] ?? null;
}
