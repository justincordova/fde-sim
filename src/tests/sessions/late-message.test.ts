import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NewSessionInput } from "@/lib/sessions/engine";

const repo = path.resolve(__dirname, "../../..");
const T0 = Date.parse("2026-12-08T15:00:00.000Z");
const MIN = 60_000;
const LATE = "One more thing: leave out anything paid to our own subsidiaries.";
const role = { provider: "claude-cli" as const, model: "haiku" };
const input: Omit<NewSessionInput, "id"> = {
  scenarioId: "duplicate-invoice-payments",
  scenarioHash: "h",
  runnerVersion: "1",
  timers: { part1Minutes: 15, part2Minutes: 30 },
  unreliable: { enabled: false, probability: 0.3 },
  roles: { client: role, assistant: role, coach: role, grader: role, generator: role },
  serverPy: "def tool(rows: list[dict]) -> dict:\n    return {}\n",
};

let root: string;
let store: typeof import("@/lib/sessions/store");
let engine: typeof import("@/lib/sessions/engine");

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "fde-late-"));
  process.env.FDE_SIM_DATA_DIR = path.join(root, "data");
  store = await import("@/lib/sessions/store");
  engine = await import("@/lib/sessions/engine");
});

afterAll(async () => rm(root, { recursive: true, force: true }));

/** A session on disk whose scenario snapshot has a late message at minute 8. */
async function sessionWithLateMessage(id: string) {
  const dir = store.sessionDir(id);
  await mkdir(path.join(dir, "scenario-snapshot"), { recursive: true });
  const seed = JSON.parse(
    await readFile(path.join(repo, "scenarios", input.scenarioId, "scenario.json"), "utf8")
  );
  await writeFile(
    path.join(dir, "scenario-snapshot", "scenario.json"),
    JSON.stringify({
      ...seed,
      timers: { ...seed.timers, part1Minutes: 15 },
      lateMessage: { atMinute: 8, content: LATE },
    })
  );
  await writeFile(path.join(dir, "client.jsonl"), "");
  await writeFile(path.join(dir, "events.jsonl"), "");
  const session = engine.createSession({ ...input, id }, T0);
  await store.saveSession(session);
  return session;
}

const unprompted = async (id: string) =>
  (await store.readLog<{ unprompted?: boolean; text: string }>(id, "client")).filter(
    (e) => e.unprompted
  );

describe("late client message delivery", () => {
  it("adds the message once, when the session is read after its minute", async () => {
    const id = "20261208-150000-late-once";
    await sessionWithLateMessage(id);
    expect((await store.loadSession(id, T0 + 7 * MIN)).lateMessageDeliveredAt).toBeNull();
    expect(await unprompted(id)).toHaveLength(0);

    const s = await store.loadSession(id, T0 + 9 * MIN);
    expect(s).toMatchObject({ clientUnread: true });
    expect(s.lateMessageDeliveredAt).toBe(new Date(T0 + 9 * MIN).toISOString());
    await store.loadSession(id, T0 + 10 * MIN);
    const entries = await unprompted(id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ text: LATE });
  });

  it("doesn't add it twice when the log already has it", async () => {
    const id = "20261208-150000-late-crash";
    await sessionWithLateMessage(id);
    await store.appendLog(id, "client", {
      role: "client",
      text: LATE,
      at: new Date(T0 + 8 * MIN).toISOString(),
      unprompted: true,
    });
    const s = await store.loadSession(id, T0 + 9 * MIN);
    expect(s.lateMessageDeliveredAt).not.toBeNull();
    expect(await unprompted(id)).toHaveLength(1);
  });

  it("waits while an older practice session is paused, and counts only time worked after a resume", async () => {
    const id = "20261208-150000-late-pause";
    const session = await sessionWithLateMessage(id);
    // New sessions can't pause; older practice sessions may be saved paused.
    const paused = {
      ...session,
      mode: "practice" as const,
      pausedAt: new Date(T0 + 2 * MIN).toISOString(),
    };
    await store.saveSession(paused);
    expect((await store.loadSession(id, T0 + 11 * MIN)).lateMessageDeliveredAt).toBeNull();

    await store.saveSession(engine.transition(paused, "resume", T0 + 12 * MIN));
    expect((await store.loadSession(id, T0 + 17 * MIN)).lateMessageDeliveredAt).toBeNull();
    expect((await store.loadSession(id, T0 + 18 * MIN)).lateMessageDeliveredAt).not.toBeNull();
    expect(await unprompted(id)).toHaveLength(1);
  });
});
