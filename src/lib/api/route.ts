import "server-only";
import { type NextRequest, NextResponse } from "next/server";
import type { z } from "zod/v4";
import { ApiError, createErrorResponse, handleApiError } from "@/lib/api-error";
import { withHttpLogging } from "@/lib/api-wrapper";
import { ConfigError } from "@/lib/config/store";
import { ExecutorError } from "@/lib/executor";
import { GradingError } from "@/lib/grading/service";
import { ProviderError } from "@/lib/providers/errors";
import { GeneratorBusy } from "@/lib/scenarios/generator";
import { SessionRuleError } from "@/lib/sessions/engine";
import { PreflightError, UnfinishedSessionError } from "@/lib/sessions/service";
import { SessionNotFound } from "@/lib/sessions/store";

function toErrorResponse(error: unknown): NextResponse {
  if (error instanceof SessionRuleError) return createErrorResponse(409, error.message, error.code);
  if (error instanceof GeneratorBusy) return createErrorResponse(409, error.message, "busy");
  if (error instanceof GradingError) return createErrorResponse(409, error.message, "grading");
  if (error instanceof SessionNotFound) return createErrorResponse(404, error.message, "not_found");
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
  return handleApiError(error);
}

type Handler<C> = (request: NextRequest, context: C) => Promise<unknown>;

/** Wraps a route handler: logging, JSON response, and consistent error mapping. */
export function jsonRoute<C = unknown>(handler: Handler<C>) {
  return (request: NextRequest, context: C) =>
    withHttpLogging(request, async () => {
      try {
        return NextResponse.json(await handler(request, context));
      } catch (error) {
        return toErrorResponse(error);
      }
    });
}

export async function readJsonBody<S extends z.ZodType>(
  request: NextRequest,
  schema: S
): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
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
