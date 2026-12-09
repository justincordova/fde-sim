import { jsonRoute } from "@/lib/api/route";
import { ApiError } from "@/lib/api-error";
import {
  ensureGraded,
  gradingFailure,
  isGrading,
  isOver,
  listGradeVersions,
  readGrade,
  startGrading,
} from "@/lib/grading/service";
import { SessionRuleError } from "@/lib/sessions/engine";
import { loadSession, withSessionLock } from "@/lib/sessions/store";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

async function gradeState(id: string, n?: number) {
  const session = await withSessionLock(id, () => loadSession(id));
  if (!isOver(session))
    return { state: "not-finished" as const, versions: [], grade: null, error: null };
  await ensureGraded(session);
  const versions = await listGradeVersions(id);
  return {
    state: isGrading(id)
      ? ("grading" as const)
      : versions.length > 0
        ? ("ready" as const)
        : ("none" as const),
    versions,
    grade: await readGrade(id, n),
    error: gradingFailure(id),
  };
}

/** The latest grade (or version ?n=), plus whether grading is running. Only after the session ends. */
export const GET = jsonRoute<Context>(async (request, { params }) => {
  const { id } = await params;
  const raw = request.nextUrl.searchParams.get("n");
  const n = raw === null ? undefined : Number(raw);
  if (n !== undefined && !Number.isInteger(n))
    throw new ApiError(400, "n must be an integer", "bad_request");
  return gradeState(id, n);
});

/** Re-grade: creates a new version in the background. */
export const POST = jsonRoute<Context>(async (_request, { params }) => {
  const { id } = await params;
  const session = await withSessionLock(id, () => loadSession(id));
  if (!isOver(session))
    throw new SessionRuleError("state", "A session can only be graded after it's finished.");
  if (!startGrading(id))
    throw new SessionRuleError("busy", "This session is already being graded.");
  return gradeState(id);
});
