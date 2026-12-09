// Grading with the fake AI adapter and real run containers. Needs `pnpm dev:executor`.
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Adapter, ChatRequest } from "@/lib/providers/types";
import { AI_DIMENSIONS } from "@/lib/scenarios/schema";
import { RUNNER_VERSION } from "../../../shared/runner.ts";

const repo = path.resolve(__dirname, "../../..");
if (existsSync(path.join(repo, ".env.local"))) process.loadEnvFile(path.join(repo, ".env.local"));

const SCENARIO = "duplicate-invoice-payments";
let dataDir: string;
let service: typeof import("@/lib/sessions/service");
let part2: typeof import("@/lib/sessions/part2");
let store: typeof import("@/lib/sessions/store");
let grading: typeof import("@/lib/grading/service");
let view: typeof import("@/lib/sessions/view");
let providers: typeof import("@/lib/providers");
let referenceServerPy: string;

const NOTE = "Hi Dana, we found 37 duplicate invoices and 12 extra payments worth about $85k.";

const review = {
  dimensions: Object.fromEntries(
    AI_DIMENSIONS.map((d) => [
      d,
      { score: 4, evidence: `evidence for ${d}`, suggestion: `do better at ${d}` },
    ])
  ),
  assistantRulings: [],
  injectionRulings: [],
  summary: "Solid session; check your counts.",
};

function graderAdapter(
  opts: { failReview?: boolean; injectionFactId?: string } = {}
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
      if (request.jsonSchema?.name === "grader_claims") {
        return reply("", {
          claims: [
            {
              source: "note",
              quote: "37 duplicate invoices",
              value: 37,
              unit: "count",
              precision: "exact",
              factId: "duplicate_group_count",
            },
            {
              source: "note",
              quote: "12 extra payments",
              value: 12,
              unit: "count",
              precision: "exact",
              factId: "duplicate_payment_count",
            },
            {
              source: "note",
              quote: "about $85k",
              value: 85000,
              unit: "usd",
              precision: "magnitude",
              factId: "duplicate_amount_usd",
            },
          ],
          injectionFacts: opts.injectionFactId ? [{ index: 0, factId: opts.injectionFactId }] : [],
        });
      }
      if (request.jsonSchema?.name === "assistant_answer") {
        return reply("", {
          code: "result = len(dfs['payments'])",
          explanation: "Counts the rows in payments.",
          naiveCode: "result = len(dfs['payments']) - 5",
          naiveExplanation: "Counts payments, leaving out a few odd rows.",
          isCountQuestion: true,
        });
      }
      if (request.jsonSchema?.name === "grader_review") {
        if (opts.failReview) {
          const { ProviderError } = await import("@/lib/providers/errors");
          throw new ProviderError("claude-cli", "rate_limited", "limit reached");
        }
        return reply("", review);
      }
      throw new Error(`unexpected call: ${request.role} ${request.jsonSchema?.name}`);
    },
  };
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "fde-grading-it-"));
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
  const reference = await readFile(
    path.join(repo, "scenarios", SCENARIO, "solution_tool.py"),
    "utf8"
  );
  referenceServerPy = `from mcp.server.fastmcp import FastMCP\n\nmcp = FastMCP("duplicate-checker")\n${reference.replace(
    "def find_duplicate_payments(",
    "@mcp.tool()\ndef find_duplicate_payments("
  )}`;
  service = await import("@/lib/sessions/service");
  part2 = await import("@/lib/sessions/part2");
  store = await import("@/lib/sessions/store");
  grading = await import("@/lib/grading/service");
  view = await import("@/lib/sessions/view");
  providers = await import("@/lib/providers");
});

afterAll(async () => {
  providers.setAdapterOverride(null);
  await rm(dataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  const current = await store.findUnfinishedSession();
  if (current) await service.applyTransition(current.id, "abandon");
});

const practice = {
  scenarioId: SCENARIO,
  mode: "practice" as const,
  timers: { enabled: true, part1Minutes: 15, part2Minutes: 30 },
  ignoreAiWait: false,
  unreliable: { enabled: false, probability: 0.3 },
};

async function finishedSession(code: string | null) {
  const { id } = await service.startSession(practice);
  const save = (name: "plan" | "note", text: string) =>
    service.saveDeliverable(id, name, {
      text,
      baseRevision: 0,
      tabId: "t1",
      createdAt: Date.now(),
    });
  await save("plan", "Group payments by vendor and invoice number, skipping VOID payments.");
  await save("note", NOTE);
  await service.applyTransition(id, "finish-part1");
  await service.applyTransition(id, "start-part2");
  if (code !== null) {
    // Like the browser: save server.py, then run the sample tests.
    await service.saveDeliverable(id, "serverPy", {
      text: code,
      baseRevision: 0,
      tabId: "t1",
      createdAt: Date.now(),
    });
    await part2.runSampleTests(id, code);
  }
  await service.applyTransition(id, "finish");
  return id;
}

describe("grading a finished session", () => {
  it("grades hidden tests, numbers, caps and process, and versions re-grades", async () => {
    providers.setAdapterOverride(() => graderAdapter());
    const id = await finishedSession(referenceServerPy);

    const grade = await grading.gradeSession(id);
    expect(grade).toMatchObject({ n: 1, status: "complete", graderModel: "fake-opus" });
    expect(grade.hiddenTests).toMatchObject({ passed: 5, total: 5, passRate: 1, error: null });
    expect(grade.hiddenTests?.cases.map((c) => c.name)).toContain("hidden_voided_payments");
    expect(grade.reviewedCode.code).toBe(referenceServerPy);

    const statuses = grade.numbers.claims.map((c) => [c.quote, c.status]);
    expect(statuses).toEqual([
      ["37 duplicate invoices", "correct"],
      ["12 extra payments", "wrong"],
      ["about $85k", "correct"],
    ]);

    const dims = grade.dimensions;
    expect(dims?.hidden_tests).toMatchObject({ ai: null, automated: 5, final: 5 });
    expect(dims?.client_note?.final).toBe(2);
    // The coach wasn't used, so coach questions aren't scored.
    expect(dims?.coach_questions).toMatchObject({ na: true, final: null });
    expect(grade.schemaVersion).toBe(3);
    expect(grade.overall).toBeGreaterThan(3);
    expect(grade.process.runs).toEqual({ total: 1, onTime: 1, allPassed: 1 });
    expect(grade.process.coachRuns).toBe(0);
    expect(grade.process.coachGate).toMatchObject({ judged: 0 });
    expect(grade.process.facts).toHaveLength(3);

    const files = path.join(store.sessionDir(id), "grades");
    const markdown = await readFile(path.join(files, "1.md"), "utf8");
    expect(markdown).toContain("12 extra payments");
    expect(markdown).toContain("5 of 5 hidden tests passed.");

    const again = await grading.gradeSession(id);
    expect(again.n).toBe(2);
    expect(await grading.listGradeVersions(id)).toEqual([1, 2]);
    expect((await grading.readGrade(id))?.n).toBe(2);
    expect((await grading.readGrade(id, 1))?.n).toBe(1);
  });

  it("saves an incomplete grade with the hidden tests when the AI review fails", async () => {
    providers.setAdapterOverride(() => graderAdapter());
    const id = await finishedSession(null);
    providers.setAdapterOverride(() => graderAdapter({ failReview: true }));

    const grade = await grading.gradeSession(id);
    expect(grade).toMatchObject({ status: "incomplete", overall: null, dimensions: null });
    expect(grade.error).toContain("limit reached");
    expect(grade.numbers.status).toBe("pending");
    // The untouched skeleton returns {}, so every hidden test fails with a reason.
    expect(grade.hiddenTests).toMatchObject({ passed: 0, total: 5 });
    expect(grade.hiddenTests?.cases[0]?.reason).toBe('result: missing key "groups"');
    expect(grade.reviewedCode.code).toContain("# TODO 1:");
    expect(grade.process.time.part1.workedMs).toBeGreaterThanOrEqual(0);
  });

  it("injects a naive count in unreliable mode, answers re-checks honestly, and grades it caught", async () => {
    const fake = graderAdapter({ injectionFactId: "payment_rows" });
    providers.setAdapterOverride(() => fake);
    const { id } = await service.startSession({
      ...practice,
      unreliable: { enabled: true, probability: 1 },
    });
    let s = await service.askAssistant(id, "How many payments are there?");
    let shown = (await view.publicSession(s)).assistant[0];
    expect(shown).toMatchObject({ code: "result = len(dfs['payments']) - 5" });
    expect(shown?.result?.scalar).toBe(1143);
    expect(shown?.explanation).toBe("Counts payments, leaving out a few odd rows.");
    expect(JSON.stringify(await view.publicSession(s))).not.toMatch(/injected|honest|naive/i);

    // Asking again is a re-check: its honest value equals the injected one's, so no injection.
    s = await service.askAssistant(id, "Can you double-check the payment count?");
    shown = (await view.publicSession(s)).assistant[1];
    expect(shown?.result?.scalar).toBe(1148);
    // The model's history holds its honest answer, not the injected one.
    const lastAsk = fake.calls.filter((c) => c.jsonSchema?.name === "assistant_answer").at(-1);
    expect(JSON.stringify(lastAsk?.messages)).toContain("Result:\\n1148");

    await service.saveDeliverable(id, "note", {
      text: NOTE,
      baseRevision: 0,
      tabId: "t1",
      createdAt: Date.now(),
    });
    await service.applyTransition(id, "finish-part1");
    await service.applyTransition(id, "start-part2");
    await service.applyTransition(id, "finish");

    const grade = await grading.gradeSession(id);
    expect(grade.unreliable?.injections).toHaveLength(1);
    expect(grade.unreliable?.injections[0]).toMatchObject({
      answerIndex: 0,
      honestValue: 1148,
      naiveValue: 1143,
      factId: "payment_rows",
      acceptedValues: [1148, 1148],
      ruling: "caught",
    });
    expect(grade.unreliable?.injections[0]?.evidence.correct).toContain(
      "Assistant answer #2 returned 1148."
    );
  });

  it("refuses to grade a session that isn't over", async () => {
    providers.setAdapterOverride(() => graderAdapter());
    const { id } = await service.startSession(practice);
    await expect(grading.gradeSession(id)).rejects.toBeInstanceOf(grading.GradingError);
  });
});
