// Full sessions with the fake AI adapter and real run containers. Needs `pnpm dev:executor`.
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
      if (request.jsonSchema?.name === "coach_gate")
        return reply("", { step: 1, understood: false, missing: "which rows count" });
      if (request.role === "coach")
        return reply("Which rows should step 1 keep?\n\nNext piece: step 1.");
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

    // Gate-based discovery: a vague question earns nothing, a specific one earns the fact.
    let s = await service.sendClientMessage(id, "Anything else I should know?");
    expect(s.disclosedFactIds).toEqual([]);
    s = await service.sendClientMessage(id, "What does VOID mean on a payment?");
    expect(s.disclosedFactIds).toEqual(["voided_payments"]);
    const replyCalls = fake.calls.filter((c) => c.jsonSchema?.name === "client_reply");
    expect(replyCalls[0]?.system).not.toContain("cancelled before any money went out");
    for (const call of replyCalls)
      expect(call.system).not.toContain("Northwind Fasteners was set up twice");

    s = await service.askAssistant(id, "How many payments are there?");
    const pub = await view.publicSession(s);
    expect(pub.assistant[0]?.result).toMatchObject({ type: "number", text: "1148", scalar: 1148 });
    expect(JSON.stringify(pub)).not.toMatch(
      /voided_payments|disclosed|qualified|naiveCode|revealCondition/
    );

    await service.saveDeliverable(id, "plan", {
      text: "Plan v1",
      baseRevision: 0,
      tabId: "t1",
      createdAt: Date.now(),
    });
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

    // Part 2 starts from the skeleton generated from the scenario's tool.
    s = await store.withSessionLock(id, () => store.loadSession(id));
    const skeleton = s.deliverables.serverPy.text;
    expect(skeleton).toContain('mcp = FastMCP("duplicate-checker")');
    expect(skeleton).toContain(
      "def find_duplicate_payments(payments: list[dict], vendors: list[dict]) -> dict:"
    );
    const files = await part2.workspaceFiles(id);
    expect(files.map((f) => f.path)).toEqual([
      "server.py",
      "tests/sample.json",
      "data/payments.csv",
      "data/vendors.csv",
    ]);
    const sample = JSON.parse(files[1]?.content ?? "{}");
    expect(sample.tests.map((t: { name: string }) => t.name)).toEqual([
      "sample_invoice_formats",
      "sample_amount_formats",
    ]);
    expect(files[1]?.content).not.toContain("hidden_");

    const stub = await part2.runSampleTests(id, skeleton);
    expect(stub).toMatchObject({ n: 1, passed: 0, total: 2, late: false });
    expect(stub.lint?.message).toBe("No problems Python would stop on");
    expect(stub.cases[0]?.reason).toBe('result: missing key "groups"');

    const broken = await part2.runSampleTests(id, "def find_duplicate_payments(:\n");
    expect(broken.lint).toMatchObject({ ok: false, line: 1 });
    expect(broken.cases.every((c) => !c.pass)).toBe(true);

    const reference = await readFile(
      path.join(repo, "scenarios", SCENARIO, "solution_tool.py"),
      "utf8"
    );
    const code = `from mcp.server.fastmcp import FastMCP\n\nmcp = FastMCP("duplicate-checker")\n${reference.replace(
      "def find_duplicate_payments(",
      "@mcp.tool()\ndef find_duplicate_payments("
    )}\nif __name__ == "__main__":\n    mcp.run()\n`;
    await service.saveDeliverable(id, "serverPy", {
      text: code,
      baseRevision: 0,
      tabId: "t1",
      createdAt: Date.now(),
    });
    const run = await part2.runSampleTests(id, code);
    expect(run).toMatchObject({ n: 3, passed: 2, total: 2, runError: null });
    expect(run.cases[0]?.actual).toEqual(run.cases[0]?.expected);
    expect(await part2.readTestRun(id, 3)).toEqual(run);
    expect(await part2.lintServerPy(id, code)).toMatchObject({ ok: true });

    s = await part2.askCoach(id, "Help me print something", code);
    const coachLog = await store.readLog<{
      role: string;
      serverPy?: string;
      gate?: unknown;
      autoRun?: boolean;
    }>(id, "coach");
    expect(coachLog[0]?.serverPy).toBe(code);
    expect(coachLog[1]).toMatchObject({
      gate: { step: 1, understood: false, missing: "which rows count" },
      autoRun: false,
    });
    expect(await store.readLog(id, "coach-runs")).toEqual([]);
    const coachCall = fake.calls.filter((c) => c.role === "coach").at(-1);
    expect(coachCall?.system).toContain("Plan v1");
    expect(coachCall?.system).not.toContain("What does VOID mean");
    expect(coachCall?.system).toContain("Run 3: 2 of 2 sample tests passed.");
    expect(coachCall?.system).not.toContain("hidden_");

    // Changed code since the last run: the coach runs the sample tests itself, apart from the
    // candidate's runs.
    const changed = `${code}\n# tweak\n`;
    s = await part2.askCoach(id, "What fails now?", changed);
    const coachRuns = await store.readLog<{ auto: boolean; passed: number }>(id, "coach-runs");
    expect(coachRuns).toMatchObject([{ auto: true, passed: 2 }]);
    expect(s.runCount).toBe(3);
    expect(fake.calls.filter((c) => c.role === "coach").at(-1)?.system).toContain(
      "You ran the sample tests yourself"
    );

    s = await service.applyTransition(id, "finish");
    expect(s.state).toBe("finished");
    expect(s.modelsUsed).toMatchObject({
      client: ["fake-haiku"],
      assistant: ["fake-haiku"],
      coach: ["fake-sonnet"],
    });
    expect((await view.publicSession(s)).hiddenTests).toBeNull();
    const hidden = await part2.ensureHiddenTests(id);
    expect(hidden).toMatchObject({ passed: 5, total: 5, error: null });
    const finalView = await view.publicSession(
      await store.withSessionLock(id, () => store.loadSession(id))
    );
    expect(finalView.hiddenTests).toMatchObject({ passed: 5, total: 5 });
    expect(JSON.stringify(finalView)).not.toContain("hidden_");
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
