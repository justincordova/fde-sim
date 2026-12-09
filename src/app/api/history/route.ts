import { jsonRoute } from "@/lib/api/route";
import { listHistory } from "@/lib/grading/history";

export const dynamic = "force-dynamic";

export const GET = jsonRoute(async () => ({ sessions: await listHistory() }));
