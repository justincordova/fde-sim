import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { sendClientMessage } from "@/lib/sessions/service";
import { publicSession } from "@/lib/sessions/view";

export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { id } = await params;
  const { message } = await readJsonBody(
    request,
    z.object({ message: z.string().trim().min(1).max(4000) })
  );
  return publicSession(await sendClientMessage(id, message));
});
