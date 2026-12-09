import { jsonRoute } from "@/lib/api/route";
import { markClientMessagesRead } from "@/lib/sessions/service";
import { publicSession } from "@/lib/sessions/view";

export const POST = jsonRoute<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const { id } = await params;
  return publicSession(await markClientMessagesRead(id));
});
