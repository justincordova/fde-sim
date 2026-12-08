import { z } from "zod/v4";
import { ROLES } from "@/constants/roles";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { RoleAssignmentSchema } from "@/lib/config/schema";
import { chat, ProviderError } from "@/lib/providers";

const BodySchema = z.object({
  role: z.enum(ROLES),
  assignment: RoleAssignmentSchema.optional(),
});

/** Sends a ping through a role's provider and reports round-trip latency. */
export const POST = jsonRoute(async (request) => {
  const { role, assignment } = await readJsonBody(request, BodySchema);
  const started = Date.now();
  try {
    const result = await chat({
      role,
      assignment,
      lowEffort: true,
      system: "You are a connectivity check. Reply with exactly the word: ready",
      messages: [{ role: "user", content: "ping" }],
    });
    return {
      ok: true,
      latencyMs: Date.now() - started,
      modelUsed: result.modelUsed,
      reply: result.text.slice(0, 80),
    };
  } catch (error) {
    if (error instanceof ProviderError) {
      return { ok: false, latencyMs: Date.now() - started, error: error.message, kind: error.kind };
    }
    throw error;
  }
});
