import "server-only";
import { childLogger } from "@/lib/logger";
import type { ScenarioTrack } from "@/lib/scenarios/schema";
import type { Session } from "@/lib/sessions/schema";
import {
  listSessionIds,
  loadPublicSnapshot,
  loadSession,
  withSessionLock,
} from "@/lib/sessions/store";
import { ensureGraded, gradingFailure, isGrading, readGrade } from "./service";
import { type GradeSummary, summarizeGrade } from "./types";

const log = childLogger("history");

export interface HistoryItem {
  id: string;
  scenarioId: string;
  scenarioTitle: string;
  createdAt: string;
  mode: Session["mode"];
  /** The scenario's track at session start (from its snapshot). */
  track: ScenarioTrack;
  state: Session["state"];
  timersEnabled: boolean;
  grading: boolean;
  /** Why the last grading run crashed (not an AI failure, which saves an incomplete grade). */
  gradingError: string | null;
  grade: GradeSummary | null;
}

/** Every session, newest first, with its latest grade. Unreadable sessions are skipped. */
export async function listHistory(): Promise<HistoryItem[]> {
  const items: HistoryItem[] = [];
  for (const id of await listSessionIds()) {
    try {
      const session = await withSessionLock(id, () => loadSession(id));
      // A session finalized just now by loadSession (its deadline passed) gets graded too.
      await ensureGraded(session);
      const scenario = await loadPublicSnapshot(id, session.scenarioId);
      const grade = await readGrade(id);
      items.push({
        id,
        scenarioId: session.scenarioId,
        scenarioTitle: scenario.title,
        createdAt: session.createdAt,
        mode: session.mode,
        track: scenario.track,
        state: session.state,
        timersEnabled: session.timers.enabled,
        grading: isGrading(id),
        gradingError: gradingFailure(id),
        grade: grade ? summarizeGrade(grade) : null,
      });
    } catch (error) {
      log.warn({ err: error, session: id }, "skipping unreadable session in history");
    }
  }
  return items;
}
