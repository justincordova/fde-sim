import { z } from "zod/v4";
import { codeTextSchema, jsonRoute, readJsonBody } from "@/lib/api/route";
import { runSampleTests } from "@/lib/sessions/part2";

/** Runs the sample tests on the given server.py. The browser saves it first, so the snapshot matches what's saved. */
export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { code } = await readJsonBody(request, z.object({ code: codeTextSchema }));
  return runSampleTests(id, code);
});
