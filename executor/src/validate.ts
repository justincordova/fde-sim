import {
  FACT_ID_RE,
  LIMITS,
  RUN_TYPES,
  type RunRequest,
  type RunType,
  SCENARIO_ID_RE,
  SESSION_ID_RE,
  TEST_SUITES,
  type TestSuite,
  TIMEOUT_BOUNDS,
} from "../../shared/runner.ts";

export class RequestError extends Error {}

export type ParsedRunRequest = RunRequest & { timeoutMs: number };

const RUN_KEYS = new Set([
  "type",
  "sessionId",
  "scenarioId",
  "timeoutMs",
  "naiveFactId",
  "code",
  "suite",
]);
const KILL_KEYS = new Set(["sessionId", "type"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectUnknownKeys(body: Record<string, unknown>, allowed: Set<string>) {
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) throw new RequestError(`unknown field: ${key}`);
  }
}

function parseRunType(value: unknown): RunType {
  if (typeof value !== "string" || !(RUN_TYPES as readonly string[]).includes(value)) {
    throw new RequestError(`type must be one of ${RUN_TYPES.join(", ")}`);
  }
  return value as RunType;
}

function parseId(value: unknown, re: RegExp, name: string): string {
  if (typeof value !== "string" || !re.test(value)) throw new RequestError(`invalid ${name}`);
  return value;
}

/**
 * Validates a start-run request. Only the documented fields are accepted; anything that
 * looks like an image, flag, command or path is rejected as an unknown field.
 */
export function parseRunRequest(body: unknown): ParsedRunRequest {
  if (!isRecord(body)) throw new RequestError("body must be a JSON object");
  rejectUnknownKeys(body, RUN_KEYS);

  const type = parseRunType(body.type);
  const sessionId = parseId(body.sessionId, SESSION_ID_RE, "sessionId");
  const scenarioId = parseId(body.scenarioId, SCENARIO_ID_RE, "scenarioId");

  const bounds = TIMEOUT_BOUNDS[type];
  let timeoutMs = bounds.default;
  if (body.timeoutMs !== undefined) {
    if (
      typeof body.timeoutMs !== "number" ||
      !Number.isInteger(body.timeoutMs) ||
      body.timeoutMs < bounds.min ||
      body.timeoutMs > bounds.max
    ) {
      throw new RequestError(
        `timeoutMs must be an integer between ${bounds.min} and ${bounds.max}`
      );
    }
    timeoutMs = body.timeoutMs;
  }

  let naiveFactId: string | undefined;
  if (body.naiveFactId !== undefined && body.naiveFactId !== null) {
    if (type !== "solution")
      throw new RequestError("naiveFactId is only allowed for solution runs");
    naiveFactId = parseId(body.naiveFactId, FACT_ID_RE, "naiveFactId");
  }

  let suite: TestSuite | undefined;
  if (type === "tests") {
    if (
      typeof body.suite !== "string" ||
      !(TEST_SUITES as readonly string[]).includes(body.suite)
    ) {
      throw new RequestError("suite must be sample or hidden");
    }
    suite = body.suite as TestSuite;
  } else if (body.suite !== undefined) {
    throw new RequestError("suite is only allowed for tests runs");
  }

  const needsCode = type === "assistant" || type === "tests" || type === "lint";
  let code: string | undefined;
  if (needsCode) {
    if (typeof body.code !== "string") throw new RequestError("code is required for this run type");
    if (Buffer.byteLength(body.code, "utf8") > LIMITS.maxCodeBytes) {
      throw new RequestError("code is too large");
    }
    code = body.code;
  } else if (body.code !== undefined) {
    throw new RequestError("code is not allowed for this run type");
  }

  return { type, sessionId, scenarioId, timeoutMs, naiveFactId, code, suite };
}

export function parseKillRequest(body: unknown): { sessionId: string; type: RunType } {
  if (!isRecord(body)) throw new RequestError("body must be a JSON object");
  rejectUnknownKeys(body, KILL_KEYS);
  return {
    sessionId: parseId(body.sessionId, SESSION_ID_RE, "sessionId"),
    type: parseRunType(body.type),
  };
}
