import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { applyTransition } from "@/lib/sessions/service";
import { publicSession } from "@/lib/sessions/view";

const BodySchema = z.object({
  action: z.enum(["finish-part1", "start-part2", "finish", "pause", "resume", "abandon"]),
});

export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { action } = await readJsonBody(request, BodySchema);
  return publicSession(await applyTransition(id, action));
});
