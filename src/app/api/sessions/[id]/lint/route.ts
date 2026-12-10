import { z } from "zod/v4";
import { codeTextSchema, jsonRoute, readJsonBody } from "@/lib/api/route";
import { lintServerPy } from "@/lib/sessions/part2";

/** The lint line for the given server.py: "No problems Python would stop on" or the first error. */
export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { code } = await readJsonBody(request, z.object({ code: codeTextSchema }));
  return lintServerPy(id, code);
});
