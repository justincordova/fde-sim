// The scenario generator with the fake AI adapter and real run containers. Needs `pnpm dev:executor`.
// Generated scenarios must live in the real scenarios/ folder (the executor's read-only mount),
// so this test uses a distinctive id and removes the folder afterwards.
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Adapter, ChatRequest } from "@/lib/providers/types";

const repo = path.resolve(__dirname, "../../..");
if (existsSync(path.join(repo, ".env.local"))) process.loadEnvFile(path.join(repo, ".env.local"));

const TEST_ID = "zz-generator-test";
const SEED = path.join(repo, "scenarios", "vendor-master-cleanup");
let dataDir: string;
let generator: typeof import("@/lib/scenarios/generator");
let scenarios: typeof import("@/lib/scenarios/store");
let providers: typeof import("@/lib/providers");

async function seedFiles() {
  const scenario = JSON.parse(await readFile(path.join(SEED, "scenario.json"), "utf8"));
  return {
    id: TEST_ID,
    scenarioJson: JSON.stringify({ ...scenario, title: "Generated vendor cleanup" }),
    generateDataPy: await readFile(path.join(SEED, "generate_data.py"), "utf8"),
    solutionPy: await readFile(path.join(SEED, "solution.py"), "utf8"),
    solutionToolPy: await readFile(path.join(SEED, "solution_tool.py"), "utf8"),
  };
}

function generatorAdapter(first: object, repaired: object): Adapter & { calls: ChatRequest[] } {
  const calls: ChatRequest[] = [];
  return {
    id: "fake",
    calls,
    async chat(request) {
      calls.push(request);
      const isRepair = request.messages.length > 1;
      return {
        text: "",
        json: isRepair ? repaired : first,
        provider: "fake",
        modelUsed: `fake-${request.model}`,
        usage: null,
        latencyMs: 5,
      };
    },
  };
}

async function waitForJob() {
  for (let i = 0; i < 600; i++) {
    const job = generator.generatorJob();
    if (job && job.status !== "running") return job;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("generation didn't finish");
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "fde-generator-it-"));
  process.env.FDE_SIM_DATA_DIR = dataDir;
  process.env.FDE_SIM_SCENARIOS_DIR = path.join(repo, "scenarios");
  const config = await import("@/lib/config/schema");
  await writeFile(
    path.join(dataDir, "config.json"),
    JSON.stringify(config.defaultConfigFor("claude-cli"))
  );
  generator = await import("@/lib/scenarios/generator");
  scenarios = await import("@/lib/scenarios/store");
  providers = await import("@/lib/providers");
  await rm(path.join(repo, "scenarios", TEST_ID), { recursive: true, force: true });
});

afterAll(async () => {
  providers.setAdapterOverride(null);
  await rm(path.join(repo, "scenarios", TEST_ID), { recursive: true, force: true });
  await rm(dataDir, { recursive: true, force: true });
});

describe("scenario generator", () => {
  it("writes a draft, repairs it once after a failed validation, and saves it unverified but playable", async () => {
    const good = await seedFiles();
    const broken = { ...good, solutionPy: "import os\nprint(os.getcwd())\n" };
    const fake = generatorAdapter(broken, good);
    providers.setAdapterOverride(() => fake);

    generator.startGeneration({ domain: "Vendor master", difficulty: "medium", theme: null });
    expect(() =>
      generator.startGeneration({ domain: null, difficulty: null, theme: null })
    ).toThrow(generator.GeneratorBusy);
    const job = await waitForJob();

    expect(job).toMatchObject({
      status: "done",
      stage: "revalidating",
      scenarioId: TEST_ID,
      result: "passed",
    });
    expect(fake.calls).toHaveLength(2);
    const repairPrompt = fake.calls[1]?.messages.at(-1)?.content ?? "";
    expect(repairPrompt).toContain("import of 'os' is not allowed");
    // The worked example (the duplicate-payments seed) is in the prompt, with its tool.
    expect(fake.calls[0]?.system).toContain("Halvorsen Marine Supply");
    expect(fake.calls[0]?.system).toContain("def find_duplicate_payments(payments, vendors):");

    const status = await scenarios.scenarioStatus(TEST_ID);
    expect(status).toMatchObject({ seed: "not-seed", review: "unverified", playable: true });
    expect(status.validation).toMatchObject({ result: "passed", mode: "rebuild" });
    const key = await scenarios.loadAnswerKey(TEST_ID);
    expect(key.facts.find((f) => f.name === "duplicate_cluster_count")?.value).toBe(52);
    expect(key.tests.map((t) => t.name)).toContain("hidden_placeholder_tax_ids");
  });

  it("reports an AI failure without leaving a scenario behind", async () => {
    providers.setAdapterOverride(() => ({
      id: "fake",
      chat: async () => {
        const { ProviderError } = await import("@/lib/providers/errors");
        throw new ProviderError("claude-cli", "rate_limited", "limit reached");
      },
    }));
    const before = await scenarios.listScenarioIds();
    generator.startGeneration({ domain: null, difficulty: null, theme: null });
    const job = await waitForJob();
    expect(job).toMatchObject({ status: "failed", scenarioId: null });
    expect(job.error).toContain("limit reached");
    expect(await scenarios.listScenarioIds()).toEqual(before);
  });
});
