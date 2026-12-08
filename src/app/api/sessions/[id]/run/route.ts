import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { runMainPy } from "@/lib/sessions/part2";

/** Runs the given main.py. The browser saves it first, so the snapshot matches what's saved. */
export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { code } = await readJsonBody(request, z.object({ code: z.string().max(200_000) }));
  return runMainPy(id, code);
});
