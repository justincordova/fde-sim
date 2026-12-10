import { z } from "zod/v4";
import { codeTextSchema, jsonRoute, readJsonBody } from "@/lib/api/route";
import { askCoach } from "@/lib/sessions/part2";
import { publicSession } from "@/lib/sessions/view";

const BodySchema = z.object({
  message: z.string().trim().min(1).max(8000),
  serverPy: codeTextSchema,
});

export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { message, serverPy } = await readJsonBody(request, BodySchema);
  return publicSession(await askCoach(id, message, serverPy));
});
