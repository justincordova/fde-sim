import { jsonRoute } from "@/lib/api/route";
import { runSetupCheck } from "@/lib/setup/check";

export const dynamic = "force-dynamic";

export const GET = jsonRoute(async () => runSetupCheck());
