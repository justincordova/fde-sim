import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { changeStep } from "@/lib/sessions/service";
import { publicSession } from "@/lib/sessions/view";

export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { step } = await readJsonBody(request, z.object({ step: z.number().int() }));
  return publicSession(await changeStep(id, step));
});
