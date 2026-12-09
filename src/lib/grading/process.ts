// Process signals computed by code: how much code came from the coach, and time worked.

import type { Session } from "@/lib/sessions/schema";

const normalize = (line: string) => line.trim().replace(/\s+/g, " ");
/** Short lines like `else:` or `)` match by chance, so they're never attributed. */
const MIN_LINE_LENGTH = 6;

function meaningfulLines(code: string): string[] {
  return code
    .split("\n")
    .map(normalize)
    .filter((l) => l.length >= MIN_LINE_LENGTH);
}

export interface CoachExchange {
  /** The server.py snapshot sent with the user's request. */
  before: string;
  /** Code blocks from the coach's reply. */
  blocks: string[];
}

export interface CoachShare {
  coachLines: number;
  totalLines: number;
  share: number;
}

/**
 * The share of the reviewed code's lines that the coach added. For each reply, only lines
 * that weren't already in the user's server.py at the time count, so "review my code" replies
 * don't credit the user's own lines to the coach.
 */
export function coachShare(code: string, exchanges: CoachExchange[]): CoachShare {
  const added = new Set<string>();
  for (const exchange of exchanges) {
    const before = new Set(meaningfulLines(exchange.before));
    for (const block of exchange.blocks) {
      for (const line of meaningfulLines(block)) if (!before.has(line)) added.add(line);
    }
  }
  const lines = meaningfulLines(code);
  const coachLines = lines.filter((l) => added.has(l)).length;
  return {
    coachLines,
    totalLines: lines.length,
    share: lines.length === 0 ? 0 : coachLines / lines.length,
  };
}

/** Time actually worked in a part: start to end, minus paused time. Null if it never ran. */
export function timeWorkedMs(session: Session, part: "part1" | "part2"): number | null {
  const { startedAt, endedAt } = session[part];
  if (!startedAt || !endedAt) return null;
  const paused = session.pauses
    .filter((p) => p.part === part)
    .reduce((sum, p) => sum + (Date.parse(p.endedAt) - Date.parse(p.startedAt)), 0);
  return Math.max(0, Date.parse(endedAt) - Date.parse(startedAt) - paused);
}

interface GateVerdictLike {
  step: number | null;
  understood: boolean;
}

export interface CoachGateStats {
  /** Coach replies that carry a gate verdict (older sessions have none). */
  judged: number;
  /** Messages about a step that explained it, so code was allowed. */
  explained: number;
  /** Messages about a step that asked without explaining it. */
  unexplained: number;
  /** Messages that weren't about writing a step. */
  general: number;
  /** Steps asked about, in the order first asked. */
  steps: number[];
  /** Steps whose first request already came with an explanation. */
  explainedFirstTime: number[];
}

/** How the consultant asked the coach, from the gate verdict stored on each coach reply. */
export function coachGateStats(entries: Array<{ role: string; gate?: GateVerdictLike }>) {
  const stats: CoachGateStats = {
    judged: 0,
    explained: 0,
    unexplained: 0,
    general: 0,
    steps: [],
    explainedFirstTime: [],
  };
  for (const e of entries) {
    if (e.role !== "coach" || !e.gate) continue;
    stats.judged++;
    const { step, understood } = e.gate;
    if (step === null) {
      stats.general++;
      continue;
    }
    if (understood) stats.explained++;
    else stats.unexplained++;
    if (!stats.steps.includes(step)) {
      stats.steps.push(step);
      if (understood) stats.explainedFirstTime.push(step);
    }
  }
  return stats;
}
