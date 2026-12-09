import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { lintServerPy } from "@/lib/sessions/part2";

/** The lint line for the given server.py: "No problems Python would stop on" or the first error. */
export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { code } = await readJsonBody(request, z.object({ code: z.string().max(200_000) }));
  return lintServerPy(id, code);
});
