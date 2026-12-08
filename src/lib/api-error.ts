import "server-only";
import { NextResponse } from "next/server";
import { logError } from "@/lib/logger";

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string | undefined;

  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function createErrorResponse(status: number, message: string, code?: string) {
  return NextResponse.json(code ? { error: message, code } : { error: message }, { status });
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return createErrorResponse(error.statusCode, error.message, error.code);
  }
  logError("Unhandled API error", error);
  return createErrorResponse(500, "Internal server error");
}
