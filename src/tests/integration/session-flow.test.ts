// Full sessions with the fake AI adapter and real run containers. Needs `pnpm dev:executor`.
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Adapter, ChatRequest } from "@/lib/providers/types";
import { RUNNER_VERSION } from "../../../shared/runner.ts";

const repo = path.resolve(__dirname, "../../..");
if (existsSync(path.join(repo, ".env.local"))) process.loadEnvFile(path.join(repo, ".env.local"));

const SCENARIO = "duplicate-invoice-payments";
let dataDir: string;
let service: typeof import("@/lib/sessions/service");
let part2: typeof import("@/lib/sessions/part2");
let store: typeof import("@/lib/sessions/store");
let view: typeof import("@/lib/sessions/view");
let providers: typeof import("@/lib/providers");

/** Routes each AI call by what it is, like a scripted model. */
function scriptedAdapter(
  overrides: { assistantCode?: string } = {}
): Adapter & { calls: ChatRequest[] } {
  const calls: ChatRequest[] = [];
  return {
    id: "fake",
    calls,
    async chat(request) {
      calls.push(request);
      const reply = (text: string, json: unknown = null) => ({
        text,
        json,
        provider: "fake" as const,
        modelUsed: `fake-${request.model}`,
        usage: null,
        latencyMs: 5,
      });
      if (request.system.includes("connectivity check")) return reply("ready");
      if (request.jsonSchema?.name === "client_gate") {
        const prompt = request.messages[0]?.content ?? "";
        const last = (prompt.split("Consultant:").at(-1) ?? "").toLowerCase();
        return reply("", { qualifiedFactIds: last.includes("void") ? ["voided_payments"] : [] });
      }
      if (request.jsonSchema?.name === "client_reply") {
        const mayShare = request.system.includes("VOID was cancelled before any money went out");
        return reply("", {
          reply: mayShare
            ? "VOID means we cancelled it before money went out."
            : "I'd have to check on that.",
          disclosedFactIds: mayShare ? ["voided_payments"] : [],
        });
      }
      if (request.jsonSchema?.name === "assistant_answer") {
        return reply("", {
          code: overrides.assistantCode ?? "result = len(dfs['payments'])",
          explanation: "Counts the rows in payments.",
          naiveCode: null,
          naiveExplanation: null,
          isCountQuestion: true,
        });
      }
      if (request.role === "coach")
        return reply("Try this:\n```python\nprint('hello from coach')\n```");
      throw new Error(`unexpected call: ${request.role} ${request.jsonSchema?.name}`);
    },
  };
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "fde-session-it-"));
  process.env.FDE_SIM_DATA_DIR = dataDir;
  process.env.FDE_SIM_SCENARIOS_DIR = path.join(repo, "scenarios");
  const config = await import("@/lib/config/schema");
  await writeFile(
    path.join(dataDir, "config.json"),
    JSON.stringify(config.defaultConfigFor("claude-cli"))
  );
  const scenarios = await import("@/lib/scenarios/store");
  const status = await scenarios.scenarioStatus(SCENARIO);
  await scenarios.recordValidation(SCENARIO, {
    hash: status.hash,
    runnerVersion: RUNNER_VERSION,
    result: "passed",
    mode: "strict",
    errors: [],
    at: new Date().toISOString(),
  });
  service = await import("@/lib/sessions/service");
  part2 = await import("@/lib/sessions/part2");
  store = await import("@/lib/sessions/store");
  view = await import("@/lib/sessions/view");
  providers = await import("@/lib/providers");
});

afterAll(async () => {
  providers.setAdapterOverride(null);
  await rm(dataDir, { recursive: true, force: true });
});

const practice = {
  scenarioId: SCENARIO,
  mode: "practice" as const,
  timers: { enabled: false, part1Minutes: 15, part2Minutes: 30 },
  ignoreAiWait: false,
  unreliable: { enabled: false, probability: 0.3 },
};

async function abandonAll() {
  const current = await store.findUnfinishedSession();
  if (current) await service.applyTransition(current.id, "abandon");
}

beforeEach(abandonAll);

describe("a full practice session", () => {
  it("runs Part 1 and Part 2 end to end, keeping hidden information server-side", async () => {
    const fake = scriptedAdapter();
    providers.setAdapterOverride(() => fake);
    const session = await service.startSession(practice);
    const id = session.id;

    await expect(service.sendClientMessage(id, "hello")).rejects.toMatchObject({ code: "locked" });
    await service.changeStep(id, 2);

    // Gate-based discovery: a vague question earns nothing, a specific one earns the fact.
    let s = await service.sendClientMessage(id, "Anything else I should know?");
    expect(s.disclosedFactIds).toEqual([]);
    s = await service.sendClientMessage(id, "What does VOID mean on a payment?");
    expect(s.disclosedFactIds).toEqual(["voided_payments"]);
    const replyCalls = fake.calls.filter((c) => c.jsonSchema?.name === "client_reply");
    expect(replyCalls[0]?.system).not.toContain("cancelled before any money went out");
    for (const call of replyCalls)
      expect(call.system).not.toContain("Northwind Fasteners was set up twice");

    await service.changeStep(id, 3);
    s = await service.askAssistant(id, "How many payments are there?");
    const pub = await view.publicSession(s);
    expect(pub.assistant[0]?.result).toMatchObject({ type: "number", text: "1148", scalar: 1148 });
    expect(JSON.stringify(pub)).not.toMatch(
      /voided_payments|disclosed|qualified|naiveCode|revealCondition/
    );

    await service.changeStep(id, 4);
    await service.saveDeliverable(id, "plan", {
      text: "Plan v1",
      baseRevision: 0,
      tabId: "t1",
      createdAt: Date.now(),
    });
    await service.changeStep(id, 5);
    await service.saveDeliverable(id, "note", {
      text: "Hi Dana",
      baseRevision: 0,
      tabId: "t1",
      createdAt: Date.now(),
    });
    await expect(
      service.saveDeliverable(id, "plan", {
        text: "other tab",
        baseRevision: 0,
        tabId: "t2",
        createdAt: Date.now(),
      })
    ).rejects.toMatchObject({ code: "conflict" });

    await service.applyTransition(id, "finish-part1");
    await expect(service.askAssistant(id, "late question")).rejects.toMatchObject({ code: "time" });
    await service.applyTransition(id, "start-part2");

    const code =
      "import pandas as pd, os\nos.makedirs('output', exist_ok=True)\n" +
      "df = pd.read_csv('data/payments.csv', dtype=str, keep_default_na=False)\n" +
      "df[['payment_id']].head(4).assign(duplicate_group='D1').to_csv('output/result.csv', index=False)\n" +
      "print(len(df))\n";
    const run = await part2.runMainPy(id, code);
    expect(run).toMatchObject({
      n: 1,
      exitCode: 0,
      late: false,
      outputFiles: ["output/result.csv"],
    });
    expect(run.stdout.trim()).toBe("1148");
    expect(run.outputs[0]?.csv?.rowCount).toBe(4);
    const saved = await readdir(path.join(store.sessionDir(id), "runs", "1", "output"));
    expect(saved).toEqual(["result.csv"]);

    s = await part2.askCoach(id, "Help me print something", code);
    const coachLog = await store.readLog<{ role: string; mainPy?: string }>(id, "coach");
    expect(coachLog[0]?.mainPy).toBe(code);
    const coachCall = fake.calls.filter((c) => c.role === "coach").at(-1);
    expect(coachCall?.system).toContain("Plan v1");
    expect(coachCall?.system).not.toContain("What does VOID mean");
    expect(coachCall?.system).toContain("Run 1: exit code 0");

    s = await service.applyTransition(id, "finish");
    expect(s.state).toBe("finished");
    expect(s.modelsUsed).toMatchObject({
      client: ["fake-haiku"],
      assistant: ["fake-haiku"],
      coach: ["fake-sonnet"],
    });
    const snapshot = JSON.parse(
      await readFile(
        path.join(store.sessionDir(id), "scenario-snapshot", "answer_key.json"),
        "utf8"
      )
    );
    expect(snapshot.facts.length).toBeGreaterThan(0);
  });

  it("repairs failing assistant code and shows the error when repairs run out", async () => {
    const fake = scriptedAdapter({ assistantCode: "result = dfs['nope']" });
    providers.setAdapterOverride(() => fake);
    const { id } = await service.startSession(practice);
    await service.changeStep(id, 2);
    await service.changeStep(id, 3);
    const s = await service.askAssistant(id, "Count something");
    const answer = (await view.publicSession(s)).assistant[0];
    expect(answer?.attempts).toBe(3);
    expect(answer?.error).toContain("KeyError");
    const repairs = fake.calls.filter((c) => c.jsonSchema?.name === "assistant_answer");
    expect(repairs.at(-1)?.messages.at(-1)?.content).toContain("That code failed");
  });

  it("gives sessions started in the same second their own folders", async () => {
    providers.setAdapterOverride(() => scriptedAdapter());
    const first = await service.startSession(practice);
    await service.applyTransition(first.id, "abandon");
    const now = Date.parse(first.createdAt);
    const second = await store.allocateSessionId(SCENARIO, now);
    expect(second).not.toBe(first.id);
    expect(second).toBe(`${first.id}-2`);
  });

  it("refuses to start a second session while one is unfinished", async () => {
    providers.setAdapterOverride(() => scriptedAdapter());
    await service.startSession(practice);
    await expect(service.startSession(practice)).rejects.toBeInstanceOf(
      service.UnfinishedSessionError
    );
  });

  it("stops before starting when pre-flight fails", async () => {
    providers.setAdapterOverride(() => ({
      id: "fake",
      chat: async () => {
        throw new (await import("@/lib/providers/errors")).ProviderError(
          "claude-cli",
          "rate_limited",
          "limit"
        );
      },
    }));
    await expect(service.startSession(practice)).rejects.toBeInstanceOf(service.PreflightError);
    expect(await store.findUnfinishedSession()).toBeNull();
  });
});

describe("timer expiry with the tab closed", () => {
  it("finalizes Part 1 and Part 2 from the saved state the next time the session loads", async () => {
    providers.setAdapterOverride(() => scriptedAdapter());
    const session = await service.startSession({ ...practice, mode: "exam" });
    const file = path.join(store.sessionDir(session.id), "session.json");
    const stored = JSON.parse(await readFile(file, "utf8"));
    const longAgo = Date.now() - 3 * 60 * 60_000;
    stored.part1.startedAt = new Date(longAgo).toISOString();
    stored.part1.deadline = new Date(longAgo + 15 * 60_000).toISOString();
    await writeFile(file, JSON.stringify(stored));
    const loaded = await store.withSessionLock(session.id, () => store.loadSession(session.id));
    expect(loaded.state).toBe("finished");
    expect(loaded.part1.endedAt).toBe(stored.part1.deadline);
    expect(loaded.finishedAt).toBe(new Date(longAgo + 47 * 60_000).toISOString());
  });
});
