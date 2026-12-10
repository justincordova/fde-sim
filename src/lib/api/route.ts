import "server-only";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod/v4";
import { TOKEN_COOKIE, TOKEN_HEADER } from "@/constants/security";
import { ApiError, createErrorResponse, handleApiError } from "@/lib/api-error";
import { withHttpLogging } from "@/lib/api-wrapper";
import { ConfigError } from "@/lib/config/store";
import { ExecutorError } from "@/lib/executor";
import { GradingError } from "@/lib/grading/service";
import { ProviderError } from "@/lib/providers/errors";
import { GeneratorBusy } from "@/lib/scenarios/generator";
import { ScenarioLoadError } from "@/lib/scenarios/store";
import { getLaunchToken, hasLaunchToken } from "@/lib/security/guard";
import { SessionRuleError } from "@/lib/sessions/engine";
import { PreflightError, UnfinishedSessionError } from "@/lib/sessions/service";
import { SessionDamaged, SessionNotFound } from "@/lib/sessions/store";
import { LIMITS } from "../../../shared/runner.ts";

/** Disk problems get a message the user can act on, instead of "Internal server error". */
const STORAGE_ERRORS: Record<string, string> = {
  ENOSPC: "The disk holding fde-sim's data folder is full. Free some space, then try again.",
  EDQUOT: "The disk quota for fde-sim's data folder is used up. Free some space, then try again.",
  EROFS: "fde-sim's data folder is read-only, so nothing can be saved.",
  EACCES: "fde-sim can't write to its data folder. Check the folder's owner and permissions.",
  EPERM: "fde-sim can't write to its data folder. Check the folder's owner and permissions.",
};

function toErrorResponse(error: unknown): NextResponse {
  if (error instanceof SessionRuleError) return createErrorResponse(409, error.message, error.code);
  if (error instanceof GeneratorBusy) return createErrorResponse(409, error.message, "busy");
  if (error instanceof GradingError) return createErrorResponse(409, error.message, "grading");
  if (error instanceof SessionNotFound) return createErrorResponse(404, error.message, "not_found");
  if (error instanceof SessionDamaged) return createErrorResponse(500, error.message, "damaged");
  if (error instanceof ScenarioLoadError)
    return createErrorResponse(409, error.message, "scenario");
  if (error instanceof UnfinishedSessionError) {
    return NextResponse.json(
      { error: error.message, code: "unfinished", sessionId: error.sessionId },
      { status: 409 }
    );
  }
  if (error instanceof PreflightError) {
    return NextResponse.json(
      { error: error.message, code: "preflight", failures: error.failures },
      { status: 424 }
    );
  }
  if (error instanceof ProviderError)
    return createErrorResponse(502, error.message, `provider_${error.kind}`);
  if (error instanceof ConfigError) return createErrorResponse(409, error.message, "config");
  if (error instanceof ExecutorError) {
    return createErrorResponse(error.isInfra ? 503 : 422, error.message, `executor_${error.code}`);
  }
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code && STORAGE_ERRORS[code])
    return createErrorResponse(507, STORAGE_ERRORS[code], "storage");
  return handleApiError(error);
}

type Handler<C> = (request: NextRequest, context: C) => Promise<unknown>;

/** Wraps a route handler: logging, JSON response, and consistent error mapping. */
export function jsonRoute<C = unknown>(handler: Handler<C>) {
  return (request: NextRequest, context: C) =>
    withHttpLogging(request, async () => {
      // The proxy checks this too; checking here as well means a path the proxy didn't match as
      // /api (an encoding quirk) still can't reach a handler without the token.
      if (
        !hasLaunchToken(
          request.cookies.get(TOKEN_COOKIE)?.value,
          request.headers.get(TOKEN_HEADER),
          getLaunchToken()
        )
      )
        return createErrorResponse(403, "Missing or stale launch token", "token");
      try {
        return NextResponse.json(await handler(request, context));
      } catch (error) {
        return toErrorResponse(error);
      }
    });
}

/**
 * Code or deliverable text, capped in UTF-8 bytes like the executor's limit, so text that saves
 * can always run (a character cap would let non-ASCII text through that the executor refuses).
 */
export const codeTextSchema = z
  .string()
  .refine((text) => Buffer.byteLength(text, "utf8") <= LIMITS.maxCodeBytes, {
    message: `must be at most ${LIMITS.maxCodeBytes / 1000} KB`,
  });

/** Well above the largest real body (a 200 KB server.py), so only junk is refused. */
export const MAX_JSON_BODY_BYTES = 1024 * 1024;

export async function readJsonBody<S extends z.ZodType>(
  request: NextRequest,
  schema: S
): Promise<z.infer<S>> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_JSON_BODY_BYTES) throw tooLarge();
  const text = await readCapped(request);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ApiError(400, "Request body must be JSON", "bad_request");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError(
      400,
      `${issue?.path.join(".") || "body"}: ${issue?.message ?? "invalid"}`,
      "bad_request"
    );
  }
  return parsed.data;
}

function tooLarge() {
  return new ApiError(413, "Request body is larger than 1 MB", "bad_request");
}

/** Reads the body as text, stopping as soon as it passes the cap (a missing or false length). */
async function readCapped(request: NextRequest): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_JSON_BODY_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
