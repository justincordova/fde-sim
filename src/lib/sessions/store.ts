import "server-only";
import {
  access,
  appendFile,
  copyFile,
  mkdir,
  open,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { z } from "zod/v4";
import { env } from "@/lib/env";
import { getExecutor } from "@/lib/executor";
import { assertRegularFile, writeFileAtomic, writeJsonAtomic } from "@/lib/fs/atomic";
import { childLogger } from "@/lib/logger";
import { AnswerKeySchema, type Scenario, ScenarioSchema } from "@/lib/scenarios/schema";
import { type PublicScenario, scenarioDir, toPublicScenario } from "@/lib/scenarios/store";
import { SESSION_ID_RE } from "../../../shared/runner.ts";
import { advance, lateMessageDue, markLateMessageDelivered } from "./engine";
import { migrateSession, type Session, SessionSchema } from "./schema";
import type { ClientLogEntry } from "./service";

const log = childLogger("sessions");

export const LOGS = ["client", "assistant", "coach", "runs", "coach-runs", "events"] as const;
export type LogName = (typeof LOGS)[number];

export class SessionDamaged extends Error {}

export class SessionNotFound extends Error {}

export function sessionsRoot(): string {
  return path.join(env.FDE_SIM_DATA_DIR, "sessions");
}

export function sessionDir(id: string): string {
  if (!SESSION_ID_RE.test(id)) throw new SessionNotFound(`invalid session id: ${id}`);
  return path.join(sessionsRoot(), id);
}

export function newSessionId(scenarioId: string, now: number): string {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  return `${stamp}-${scenarioId}`.toLowerCase().slice(0, 96);
}

/** A session id whose folder doesn't exist yet: two sessions started in the same second get a suffix. */
export async function allocateSessionId(scenarioId: string, now: number): Promise<string> {
  const base = newSessionId(scenarioId, now);
  for (let n = 1; n < 100; n++) {
    const id = n === 1 ? base : `${base.slice(0, 92)}-${n}`;
    const taken = await access(sessionDir(id)).then(
      () => true,
      () => false
    );
    if (!taken) return id;
  }
  throw new Error("Couldn't allocate a session id.");
}

// ─── Per-session lock ─────────────────────────────────────────────────────────

const locks = globalThis as unknown as { fdeSimSessionLocks?: Map<string, Promise<unknown>> };

/** Serializes read-modify-write of one session. Never hold it across an AI call or a run. */
export async function withSessionLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  locks.fdeSimSessionLocks ??= new Map();
  const map = locks.fdeSimSessionLocks;
  const previous = map.get(id) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(fn);
  map.set(id, run);
  try {
    return await run;
  } finally {
    if (map.get(id) === run) map.delete(id);
  }
}

// ─── Reading and writing ─────────────────────────────────────────────────────

async function readSessionFile(id: string): Promise<Session> {
  let raw: string;
  try {
    raw = await readFile(path.join(sessionDir(id), "session.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new SessionNotFound(`Session ${id} doesn't exist.`);
    throw error;
  }
  try {
    return SessionSchema.parse(migrateSession(JSON.parse(raw)));
  } catch (error) {
    throw new SessionDamaged(
      `Session ${id}'s file (session.json) is damaged and can't be read: ${(error as Error).message.slice(0, 200)}`
    );
  }
}

export async function saveSession(session: Session): Promise<void> {
  const dir = sessionDir(session.id);
  await writeJsonAtomic(path.join(dir, "session.json"), session);
  await writeFileAtomic(path.join(dir, "server.py"), session.deliverables.serverPy.text);
}

/**
 * Loads a session and applies any deadlines that passed while nobody was looking.
 * Call inside withSessionLock.
 */
export async function loadSession(id: string, now = Date.now()): Promise<Session> {
  const stored = await readSessionFile(id);
  const advanced = advance(stored, now);
  const { changed, part2Ended } = advanced;
  if (changed) {
    await saveSession(advanced.session);
    await appendLog(id, "events", {
      type: "state",
      state: advanced.session.state,
      at: new Date(now).toISOString(),
    });
  }
  const session = await deliverLateMessage(advanced.session, now);
  if (part2Ended) {
    getExecutor()
      .kill(id, "tests")
      .catch((error: Error) =>
        log.warn({ err: error, session: id }, "couldn't kill Part 2 runs at the deadline")
      );
  }
  return session;
}

/**
 * Adds the scenario's late client message to the client chat once Part 1 reaches its time.
 * Idempotent: the session records the delivery and the log is checked first, so a crash between
 * the two writes never sends it twice. Call inside withSessionLock.
 */
async function deliverLateMessage(session: Session, now: number): Promise<Session> {
  if (session.state !== "part1" || session.pausedAt || session.lateMessageDeliveredAt) {
    return session;
  }
  let scenario: Scenario;
  try {
    scenario = await loadScenarioSnapshot(session.id);
  } catch (error) {
    log.warn(
      { err: error, session: session.id },
      "couldn't read the scenario for the late message"
    );
    return session;
  }
  const late = scenario.lateMessage;
  if (!late || !lateMessageDue(session, late.atMinute, scenario.timers.part1Minutes, now)) {
    return session;
  }
  const at = new Date(now).toISOString();
  const entries = await readLog<ClientLogEntry>(session.id, "client");
  if (!entries.some((e) => e.unprompted)) {
    await appendLog(session.id, "client", {
      role: "client",
      text: late.content,
      at,
      late: false,
      unprompted: true,
    } satisfies ClientLogEntry);
  }
  const next = markLateMessageDelivered(session, now);
  await saveSession(next);
  await appendLog(session.id, "events", { type: "late_message", at });
  return next;
}

export async function updateSession(
  id: string,
  fn: (session: Session, now: number) => Session | Promise<Session>
): Promise<Session> {
  return withSessionLock(id, async () => {
    const now = Date.now();
    const current = await loadSession(id, now);
    const next = await fn(current, now);
    if (next !== current) await saveSession(next);
    return next;
  });
}

export async function createSessionFiles(session: Session): Promise<void> {
  const dir = sessionDir(session.id);
  await mkdir(sessionsRoot(), { recursive: true });
  // Not recursive: fails if the folder exists, so a session never writes into another's folder.
  await mkdir(dir);
  await mkdir(path.join(dir, "scenario-snapshot"), { recursive: true });
  await mkdir(path.join(dir, "runs"), { recursive: true });
  for (const file of ["scenario.json", "answer_key.json"]) {
    const source = path.join(/*turbopackIgnore: true*/ scenarioDir(session.scenarioId), file);
    await assertRegularFile(source);
    await copyFile(source, path.join(dir, "scenario-snapshot", file));
  }
  for (const name of LOGS) await writeFile(path.join(dir, `${name}.jsonl`), "", { flag: "a" });
  await saveSession(session);
}

/** The scenario as it was when the session started. Grading always uses this snapshot. */
export async function loadScenarioSnapshot(id: string): Promise<Scenario> {
  const raw = await readFile(
    path.join(sessionDir(id), "scenario-snapshot", "scenario.json"),
    "utf8"
  );
  return ScenarioSchema.parse(JSON.parse(raw));
}

/** What an older snapshot (scenario schema 1, before Part 2 tools) still has to show. */
const LegacySnapshotSchema = z.object({
  title: z.string().catch("Older session"),
  domain: z.string().catch(""),
  difficulty: z.enum(["easy", "medium", "hard"]).catch("medium"),
  summary: z.string().catch(""),
  persona: z
    .object({ name: z.string(), title: z.string(), company: z.string() })
    .catch({ name: "Client", title: "", company: "" }),
  brief: z.string().catch(""),
  steps: z
    .object({
      read: z.string().catch(""),
      ask: z.string().catch(""),
      count: z.string().catch(""),
      plan: z.string().catch(""),
      note: z.string().catch(""),
      part2: z.string().catch(""),
    })
    .catch({ read: "", ask: "", count: "", plan: "", note: "", part2: "" }),
  files: z.array(z.object({ name: z.string(), description: z.string() })).catch([]),
  timers: z
    .object({ part1Minutes: z.number(), part2Minutes: z.number() })
    .catch({ part1Minutes: 15, part2Minutes: 30 }),
});

/**
 * A session's scenario as the browser may see it. Sessions from before Part 2 tools have an
 * older snapshot the current schema refuses; they still show (in History and their report) with
 * an empty tool spec, since they're over and can't be played.
 */
export async function loadPublicSnapshot(id: string, scenarioId: string): Promise<PublicScenario> {
  try {
    return toPublicScenario(scenarioId, await loadScenarioSnapshot(id));
  } catch (error) {
    if (error instanceof SessionNotFound || (error as NodeJS.ErrnoException).code) throw error;
    const raw = JSON.parse(
      await readFile(path.join(sessionDir(id), "scenario-snapshot", "scenario.json"), "utf8")
    );
    // Only the older format falls back; a damaged current snapshot is still an error.
    if (raw?.schemaVersion !== undefined && raw.schemaVersion !== 1) throw error;
    return {
      id: scenarioId,
      ...LegacySnapshotSchema.parse(raw),
      track: "assessment",
      tool: { server: "", name: "", params: [], docstring: "", todos: [] },
    };
  }
}

export async function loadAnswerKeySnapshot(id: string) {
  const raw = await readFile(
    path.join(sessionDir(id), "scenario-snapshot", "answer_key.json"),
    "utf8"
  );
  return AnswerKeySchema.parse(JSON.parse(raw));
}

// ─── Append-only logs ─────────────────────────────────────────────────────────

export async function appendLog(
  id: string,
  name: LogName,
  entry: Record<string, unknown>
): Promise<void> {
  const file = path.join(sessionDir(id), `${name}.jsonl`);
  // After a crash mid-append the file ends in a torn line; start on a fresh line so this entry
  // isn't glued onto it and lost with it.
  const torn = !(await endsWithNewline(file));
  await appendFile(file, `${torn ? "\n" : ""}${JSON.stringify(entry)}\n`);
}

/** True for a missing or empty file, or one whose last byte is a newline. */
async function endsWithNewline(file: string): Promise<boolean> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, "r");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw error;
  }
  try {
    const { size } = await handle.stat();
    if (size === 0) return true;
    const last = Buffer.alloc(1);
    await handle.read(last, 0, 1, size - 1);
    return last[0] === 0x0a;
  } finally {
    await handle.close();
  }
}

export async function readLog<T = Record<string, unknown>>(
  id: string,
  name: LogName
): Promise<T[]> {
  let raw: string;
  try {
    raw = await readFile(path.join(sessionDir(id), `${name}.jsonl`), "utf8");
  } catch (error) {
    // A missing log is an empty one; any other read error must not look like an empty transcript.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const entries: T[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line) as T);
    } catch {
      // A torn last line from a crash mid-append: skip it rather than lose the whole log.
    }
  }
  return entries;
}

// ─── Listing ─────────────────────────────────────────────────────────────────

export async function listSessionIds(): Promise<string[]> {
  // No sessions folder yet means no sessions; any other error must not look like an empty list.
  const entries = await readdir(sessionsRoot(), { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  );
  return entries
    .filter((e) => e.isDirectory() && SESSION_ID_RE.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();
}

/** The stored state, read without migrating or advancing; null when unreadable. */
async function storedState(id: string): Promise<string | null> {
  try {
    const raw = JSON.parse(await readFile(path.join(sessionDir(id), "session.json"), "utf8"));
    return typeof raw?.state === "string" ? raw.state : null;
  } catch {
    return null;
  }
}

/** The one unfinished session, if any (after applying deadlines). */
export async function findUnfinishedSession(): Promise<Session | null> {
  for (const id of await listSessionIds()) {
    // Over is final, so finished sessions are skipped without locking or loading them.
    const stored = await storedState(id);
    if (stored === "finished" || stored === "abandoned") continue;
    try {
      const session = await withSessionLock(id, () => loadSession(id));
      if (session.state === "part1" || session.state === "between" || session.state === "part2")
        return session;
    } catch (error) {
      log.warn({ err: error, session: id }, "skipping unreadable session");
    }
  }
  return null;
}
