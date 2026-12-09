import "server-only";
import { childLogger } from "@/lib/logger";
import type { Session } from "@/lib/sessions/schema";
import {
  listSessionIds,
  loadScenarioSnapshot,
  loadSession,
  withSessionLock,
} from "@/lib/sessions/store";
import { isGrading, readGrade } from "./service";
import { type GradeSummary, summarizeGrade } from "./types";

const log = childLogger("history");

export interface HistoryItem {
  id: string;
  scenarioId: string;
  scenarioTitle: string;
  createdAt: string;
  mode: Session["mode"];
  state: Session["state"];
  timersEnabled: boolean;
  grading: boolean;
  grade: GradeSummary | null;
}

/** Every session, newest first, with its latest grade. Unreadable sessions are skipped. */
export async function listHistory(): Promise<HistoryItem[]> {
  const items: HistoryItem[] = [];
  for (const id of await listSessionIds()) {
    try {
      const session = await withSessionLock(id, () => loadSession(id));
      const scenario = await loadScenarioSnapshot(id);
      const grade = await readGrade(id);
      items.push({
        id,
        scenarioId: session.scenarioId,
        scenarioTitle: scenario.title,
        createdAt: session.createdAt,
        mode: session.mode,
        state: session.state,
        timersEnabled: session.timers.enabled,
        grading: isGrading(id),
        grade: grade ? summarizeGrade(grade) : null,
      });
    } catch (error) {
      log.warn({ err: error, session: id }, "skipping unreadable session in history");
    }
  }
  return items;
}
