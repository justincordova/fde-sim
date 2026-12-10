import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, rename, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import type { ExecutorErrorBody, ExecutorErrorCode } from "../../shared/runner.ts";
import { getStatus, isStatusHealthy } from "./docker.ts";
import { cleanupLeftovers, InfraError, killSessionRuns, runJob, runSmoke } from "./jobs.ts";
import { ScenarioFileError } from "./scenario-files.ts";
import { parseKillRequest, parseRunRequest, RequestError } from "./validate.ts";

const PORT = Number(process.env.FDE_SIM_EXECUTOR_PORT ?? 3100);
const config = {
  execRoot: process.env.FDE_SIM_EXEC_ROOT ?? "/exec",
  scenariosRoot: process.env.FDE_SIM_SCENARIOS_DIR ?? "/scenarios",
  localScenariosRoot: process.env.FDE_SIM_LOCAL_SCENARIOS_DIR ?? "/scenarios.local",
};
const SECRET_FILE = process.env.FDE_SIM_SECRET_FILE ?? "/secret/executor-secret";
const MAX_BODY_BYTES = 1024 * 1024;

function log(level: "info" | "warn" | "error", msg: string, meta: Record<string, unknown> = {}) {
  process.stdout.write(
    `${JSON.stringify({ level, time: new Date().toISOString(), service: "executor", msg, ...meta })}\n`
  );
}

/**
 * Uses FDE_SIM_EXECUTOR_SECRET in dev mode, otherwise a fresh secret per start. Either way the
 * secret is written to the shared file, so a containerized app always reads the one in use.
 */
async function loadSecret(): Promise<string> {
  const fromEnv = process.env.FDE_SIM_EXECUTOR_SECRET;
  if (fromEnv && fromEnv.length < 32) {
    throw new Error("FDE_SIM_EXECUTOR_SECRET must be at least 32 characters");
  }
  const secret = fromEnv || randomBytes(32).toString("hex");
  await mkdir(path.dirname(SECRET_FILE), { recursive: true });
  const tmp = `${SECRET_FILE}.tmp`;
  await writeFile(tmp, secret, { mode: 0o644 });
  await chmod(tmp, 0o644);
  await rename(tmp, SECRET_FILE);
  return secret;
}

function send(res: ServerResponse, status: number, body: unknown) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(json),
  });
  res.end(json);
}

function sendError(res: ServerResponse, status: number, code: ExecutorErrorCode, error: string) {
  send(res, status, { error, code } satisfies ExecutorErrorBody);
}

/** A client that stops sending mid-body can't hold the connection open forever. */
const BODY_TIMEOUT_MS = 30_000;

let statusCache: { at: number; status: Promise<Awaited<ReturnType<typeof getStatus>>> } | null =
  null;
function cachedStatus() {
  if (!statusCache || Date.now() - statusCache.at > 5_000)
    statusCache = { at: Date.now(), status: getStatus() };
  return statusCache.status;
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => {
      reject(new RequestError("request body took too long"));
      req.destroy();
    }, BODY_TIMEOUT_MS);
    const done = () => clearTimeout(timer);
    req.on("end", done);
    req.on("error", done);
    req.on("close", done);
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new RequestError("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new RequestError("body must be valid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function authorized(req: IncomingMessage, secret: string): boolean {
  const header = req.headers.authorization ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function main() {
  const secret = await loadSecret();
  try {
    await cleanupLeftovers(config);
  } catch (error) {
    log("warn", "startup cleanup failed", { error: (error as Error).message });
  }

  const server = createServer(async (req, res) => {
    const url = req.url ?? "/";
    try {
      if (req.method === "GET" && url === "/health") {
        // Unauthenticated, so it's served from a short cache instead of running docker each time.
        const status = await cachedStatus();
        send(res, isStatusHealthy(status) ? 200 : 503, { ok: isStatusHealthy(status) });
        return;
      }
      if (!authorized(req, secret)) {
        sendError(res, 401, "unauthorized", "missing or invalid executor secret");
        return;
      }
      if (req.method === "GET" && url === "/status") {
        send(res, 200, await getStatus());
        return;
      }
      if (req.method === "POST" && url === "/smoke") {
        send(res, 200, await runSmoke());
        return;
      }
      if (req.method === "POST" && url === "/runs") {
        const parsed = parseRunRequest(await readBody(req));
        const result = await runJob(config, parsed);
        log("info", "run finished", {
          type: parsed.type,
          sessionId: parsed.sessionId,
          exitCode: result.exitCode,
          durationMs: result.durationMs,
          killReason: result.killReason,
        });
        send(res, 200, result);
        return;
      }
      if (req.method === "POST" && url === "/kill") {
        const { sessionId, type } = parseKillRequest(await readBody(req));
        send(res, 200, { killed: killSessionRuns(sessionId, type) });
        return;
      }
      sendError(res, 404, "bad_request", "not found");
    } catch (error) {
      if (error instanceof RequestError) sendError(res, 400, "bad_request", error.message);
      else if (error instanceof ScenarioFileError) sendError(res, 422, "scenario", error.message);
      else if (error instanceof InfraError) sendError(res, 503, "infra", error.message);
      else {
        log("error", "unhandled executor error", { error: (error as Error).message, url });
        sendError(res, 503, "infra", "unexpected executor error (details are in the executor log)");
      }
    }
  });

  server.requestTimeout = 0;
  server.listen(PORT, "0.0.0.0", () => log("info", "executor listening", { port: PORT }));
  const shutdown = () => server.close(() => process.exit(0));
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error) => {
  log("error", "executor failed to start", { error: (error as Error).message });
  process.exit(1);
});
