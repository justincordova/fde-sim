import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { recordEvent } from "@/lib/sessions/service";

const EventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("paste"),
    target: z.enum(["serverPy", "plan", "note"]),
    length: z.number().int().min(0).max(10_000_000),
  }),
  z.object({
    type: z.literal("coach-insert"),
    mode: z.enum(["insert", "replace"]),
    coachMessageAt: z.string().max(64),
    lines: z.number().int().min(0).max(100_000),
  }),
]);

/** Paste and code-insert events, kept as supporting evidence for grading. */
export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  await recordEvent(id, await readJsonBody(request, EventSchema));
  return { ok: true };
});
