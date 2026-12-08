import "server-only";
import { pino } from "pino";
import { env } from "@/lib/env";

const IS_PROD = env.NODE_ENV === "production";
const IS_TEST = env.NODE_ENV === "test";

const LOG_LEVEL = env.LOG_LEVEL ?? (IS_PROD ? "info" : "debug");

// ─── Redaction ─────────────────────────────────────────────────────────────
// Pino redacts by exact path. Cover common sensitive keys at the top level and
// one level deep (the typical shapes for request/meta objects).

const SENSITIVE_KEYS = ["password", "token", "authorization", "secret", "apikey"];

const redactPaths = SENSITIVE_KEYS.flatMap((key) => [key, `*.${key}`]);

// ─── Logger ──────────────────────────────────────────────────────────────────
// Logs structured JSON to stdout. In production the platform (Vercel, Docker,
// etc.) captures stdout — no file transports, which do not work on serverless.
// In development, pino-pretty renders human-readable colored output.

const logger = pino({
  level: IS_TEST ? "silent" : LOG_LEVEL,
  redact: { paths: redactPaths, censor: "[REDACTED]" },
  // pino-pretty is a devDependency and must never load in production.
  transport: IS_PROD
    ? undefined
    : {
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "SYS:yyyy-mm-dd HH:MM:ss",
          ignore: "pid,hostname",
        },
      },
});

// ─── Child logger factory ─────────────────────────────────────────────────────
// Usage: const log = childLogger("auth"); log.info("user signed in");

export const childLogger = (service: string) => logger.child({ service });

// ─── Helpers ──────────────────────────────────────────────────────────────────

export const logError = (message: string, error?: unknown, meta?: Record<string, unknown>) => {
  const err = error instanceof Error ? error : new Error(String(error));
  // Pino's standard `err` serializer renders the message and stack.
  logger.error({ err, ...meta }, message);
};

export const logHttp = (method: string, url: string, status?: number, duration?: number) => {
  logger.info({ type: "http", status, duration }, `${method} ${url}`);
};

export default logger;
