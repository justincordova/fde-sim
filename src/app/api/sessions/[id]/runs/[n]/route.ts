import { jsonRoute } from "@/lib/api/route";
import { ApiError } from "@/lib/api-error";
import { readTestRun } from "@/lib/sessions/part2";
import { loadSession, withSessionLock } from "@/lib/sessions/store";

export const dynamic = "force-dynamic";

export const GET = jsonRoute<{ params: Promise<{ id: string; n: string }> }>(
  async (_request, { params }) => {
    const { id, n } = await params;
    const number = Number(n);
    if (!Number.isInteger(number) || number < 1) throw new ApiError(404, "No such run");
    await withSessionLock(id, () => loadSession(id));
    return readTestRun(id, number);
  }
);
