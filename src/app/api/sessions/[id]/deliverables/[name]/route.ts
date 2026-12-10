import { z } from "zod/v4";
import { codeTextSchema, jsonRoute, readJsonBody } from "@/lib/api/route";
import { ApiError } from "@/lib/api-error";
import { DELIVERABLES, type DeliverableName } from "@/lib/sessions/schema";
import { saveDeliverable } from "@/lib/sessions/service";

const BodySchema = z.object({
  text: codeTextSchema,
  baseRevision: z.number().int().min(0),
  tabId: z.string().min(1).max(64),
  /** When the browser made this edit, converted to server time with the measured clock offset. */
  createdAt: z.number(),
});

export const PUT = jsonRoute<{ params: Promise<{ id: string; name: string }> }>(
  async (request, { params }) => {
    const { id, name } = await params;
    if (!(DELIVERABLES as readonly string[]).includes(name))
      throw new ApiError(404, "No such deliverable");
    const body = await readJsonBody(request, BodySchema);
    const session = await saveDeliverable(id, name as DeliverableName, body);
    const saved = session.deliverables[name as DeliverableName];
    return { revision: saved.revision, serverNow: new Date().toISOString() };
  }
);
