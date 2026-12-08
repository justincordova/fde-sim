import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { askAssistant } from "@/lib/sessions/service";
import { publicSession } from "@/lib/sessions/view";

export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { question } = await readJsonBody(
    request,
    z.object({ question: z.string().trim().min(1).max(4000) })
  );
  return publicSession(await askAssistant(id, question));
});
