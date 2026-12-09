import { z } from "zod/v4";
import { jsonRoute, readJsonBody } from "@/lib/api/route";
import { ApiError } from "@/lib/api-error";
import {
  cancelLogin,
  LoginError,
  loginStatus,
  startLogin,
  submitLoginCode,
} from "@/lib/setup/login";

export const dynamic = "force-dynamic";

const BodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), provider: z.enum(["claude", "codex"]) }),
  z.object({
    action: z.literal("code"),
    code: z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .regex(/^[A-Za-z0-9#_.~-]+$/, "That doesn't look like a sign-in code."),
  }),
  z.object({ action: z.literal("cancel") }),
]);

/** The sign-in in progress, if any: its state, the link to open, and (Codex) the code to enter. */
export const GET = jsonRoute(async () => ({ job: loginStatus() }));

export const POST = jsonRoute(async (request) => {
  const body = await readJsonBody(request, BodySchema);
  try {
    if (body.action === "start") return { job: await startLogin(body.provider) };
    if (body.action === "code") return { job: submitLoginCode(body.code) };
    return { job: cancelLogin() };
  } catch (error) {
    if (error instanceof LoginError) throw new ApiError(409, error.message);
    throw error;
  }
});
