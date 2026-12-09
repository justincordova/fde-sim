import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RUNNER_VERSION } from "../../../shared/runner.ts";

const repo = path.resolve(__dirname, "../../..");
let root: string;
let store: typeof import("@/lib/scenarios/store");
let validate: typeof import("@/lib/scenarios/validate");
let executorModule: typeof import("@/lib/executor");

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "fde-trust-"));
  process.env.FDE_SIM_SCENARIOS_DIR = path.join(root, "scenarios");
  process.env.FDE_SIM_DATA_DIR = path.join(root, "data");
  for (const id of ["duplicate-invoice-payments", "vendor-master-cleanup"]) {
    await cp(path.join(repo, "scenarios", id), path.join(root, "scenarios", id), {
      recursive: true,
    });
  }
  await cp(
    path.join(repo, "scenarios", "seeds.lock.json"),
    path.join(root, "scenarios", "seeds.lock.json")
  );
  // A copy of a seed under a new id is a regular, unverified scenario.
  await cp(
    path.join(repo, "scenarios", "vendor-master-cleanup"),
    path.join(root, "scenarios", "my-scenario"),
    {
      recursive: true,
    }
  );
  store = await import("@/lib/scenarios/store");
  validate = await import("@/lib/scenarios/validate");
  executorModule = await import("@/lib/executor");
});

afterAll(async () => rm(root, { recursive: true, force: true }));

const passed = (hash: string) => ({
  hash,
  runnerVersion: RUNNER_VERSION,
  result: "passed" as const,
  mode: "strict" as const,
  errors: [],
  at: new Date().toISOString(),
});

describe("trust state", () => {
  it("recognizes seeds from the manifest and treats them as verified", async () => {
    const status = await store.scenarioStatus("duplicate-invoice-payments");
    expect(status).toMatchObject({
      seed: "seed",
      review: "verified",
      validation: null,
      playable: false,
    });
  });

  it("only playable once validation passed for the current hash", async () => {
    const before = await store.scenarioStatus("duplicate-invoice-payments");
    await store.recordValidation("duplicate-invoice-payments", passed(before.hash));
    expect((await store.scenarioStatus("duplicate-invoice-payments")).playable).toBe(true);
  });

  it("resets validation and review when the scenario's files change", async () => {
    const status = await store.scenarioStatus("my-scenario");
    expect(status).toMatchObject({ seed: "not-seed", review: "unverified" });
    await store.recordValidation("my-scenario", passed(status.hash));
    await store.recordVerified("my-scenario", status.hash);
    expect(await store.scenarioStatus("my-scenario")).toMatchObject({
      review: "verified",
      playable: true,
    });

    await writeFile(
      path.join(root, "scenarios", "my-scenario", "solution.py"),
      "print('edited')\n"
    );
    expect(await store.scenarioStatus("my-scenario")).toMatchObject({
      review: "unverified",
      validation: null,
      playable: false,
    });
  });

  it("shows an edited seed as a modified seed, which is no longer verified", async () => {
    await writeFile(
      path.join(root, "scenarios", "vendor-master-cleanup", "data", "spend.csv"),
      "x\n1\n"
    );
    expect(await store.scenarioStatus("vendor-master-cleanup")).toMatchObject({
      seed: "modified-seed",
      review: "unverified",
    });
  });

  it("a scenario folder can't mark itself validated or verified", async () => {
    const dir = path.join(root, "scenarios", "my-scenario");
    await writeFile(path.join(dir, "validation.json"), JSON.stringify({ result: "passed" }));
    await writeFile(path.join(dir, "state.json"), JSON.stringify({ review: "verified" }));
    const status = await store.scenarioStatus("my-scenario");
    expect(status.validation).toBeNull();
    expect(status.review).toBe("unverified");
  });
});

describe("validation and infrastructure failures", () => {
  it("records nothing when the executor is unreachable", async () => {
    const down = {
      run: async () => {
        throw new executorModule.ExecutorError("infra", "Can't reach the executor");
      },
    } as unknown as import("@/lib/executor").ExecutorClient;
    await expect(
      validate.validateScenario("duplicate-invoice-payments", { executor: down })
    ).rejects.toBeInstanceOf(validate.InfraUnavailable);
    const status = await store.scenarioStatus("my-scenario");
    expect(status.validation).toBeNull();
  });

  it("never runs rebuild mode on a seed", async () => {
    await expect(
      validate.validateScenario("duplicate-invoice-payments", { mode: "rebuild" })
    ).rejects.toThrow(/never runs on seeds/);
  });
});

describe("solution output parsing", () => {
  it("reads facts from the last stdout line and compares within tolerance", () => {
    const facts = validate.parseSolutionFacts(
      'debug line\n{"facts":[{"name":"total_usd","value":10.004,"unit":"usd","tolerance":0.01}]}\n'
    );
    expect(
      validate.compareFacts([{ name: "total_usd", value: 10, unit: "usd", tolerance: 0.01 }], facts)
    ).toEqual([]);
    expect(
      validate.compareFacts(
        [{ name: "total_usd", value: 11, unit: "usd", tolerance: 0.01 }],
        facts
      )[0]
    ).toContain("expected 11");
  });

  it("rejects output without facts", () => {
    expect(() => validate.parseSolutionFacts("hello")).toThrow(/last line/);
  });
});

describe("seed manifest", () => {
  it("treats a malformed manifest as no seeds in the app, but fails strict readers", async () => {
    const manifest = path.join(root, "scenarios", "seeds.lock.json");
    await writeFile(manifest, '{"seeds": "oops"}');
    try {
      expect((await store.loadSeedManifest()).size).toBe(0);
      expect((await store.scenarioStatus("duplicate-invoice-payments")).seed).toBe("not-seed");
      await expect(store.loadSeedManifest({ strict: true })).rejects.toBeInstanceOf(
        store.ManifestError
      );
    } finally {
      await cp(path.join(repo, "scenarios", "seeds.lock.json"), manifest);
    }
  });
});
