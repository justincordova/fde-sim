import type { NextRequest } from "next/server";
import { z } from "zod/v4";
import { PROVIDERS } from "@/constants/roles";
import { jsonRoute } from "@/lib/api/route";
import { ApiError } from "@/lib/api-error";
import { listModels } from "@/lib/setup/models";

export const dynamic = "force-dynamic";

/** Models to pick from for one provider: `?provider=anthropic-api`. */
export const GET = jsonRoute(async (request: NextRequest) => {
  const parsed = z.enum(PROVIDERS).safeParse(request.nextUrl.searchParams.get("provider"));
  if (!parsed.success) throw new ApiError(400, "Unknown provider.");
  return listModels(parsed.data);
});
