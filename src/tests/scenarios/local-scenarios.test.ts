import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RUNNER_VERSION } from "../../../shared/runner.ts";

const repo = path.resolve(__dirname, "../../..");
let root: string;
let store: typeof import("@/lib/scenarios/store");

const repoDir = (id: string) => path.join(root, "scenarios", id);
const localDir = (id: string) => path.join(root, "scenarios.local", id);

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "fde-local-"));
  process.env.FDE_SIM_SCENARIOS_DIR = path.join(root, "scenarios");
  process.env.FDE_SIM_DATA_DIR = path.join(root, "data");
  delete process.env.FDE_SIM_LOCAL_SCENARIOS_DIR;
  const seed = (id: string) => path.join(repo, "scenarios", id);
  await cp(seed("duplicate-invoice-payments"), repoDir("duplicate-invoice-payments"), {
    recursive: true,
  });
  await cp(seed("vendor-master-cleanup"), localDir("my-local"), { recursive: true });
  // Same id as a repo seed, with different content: the repo's copy must win.
  await cp(seed("meal-allowance-overages"), localDir("duplicate-invoice-payments"), {
    recursive: true,
  });
  await mkdir(localDir("Not_A_Valid_Id"));
  await symlink(localDir("my-local"), localDir("linked-local"));
  store = await import("@/lib/scenarios/store");

  // A manifest entry for a local id must not make it a seed.
  const manifest = JSON.parse(
    await readFile(path.join(repo, "scenarios", "seeds.lock.json"), "utf8")
  ) as { seeds: Array<{ id: string; hash: string }> };
  const { contentHash } = await import("@/lib/scenarios/hash");
  manifest.seeds.push({ id: "my-local", hash: await contentHash(localDir("my-local")) });
  await writeFile(path.join(root, "scenarios", "seeds.lock.json"), JSON.stringify(manifest));
});

afterAll(async () => rm(root, { recursive: true, force: true }));

describe("local scenarios", () => {
  it("defaults to a scenarios.local folder next to the scenarios folder", () => {
    expect(store.localScenariosRoot()).toBe(path.join(root, "scenarios.local"));
  });

  it("lists repo and local scenarios together, once each, skipping symlinks and bad ids", async () => {
    expect(await store.listScenarioIds()).toEqual(["duplicate-invoice-payments", "my-local"]);
  });

  it("resolves a local id to its local folder and a shared id to the repo", () => {
    expect(store.scenarioSource("my-local")).toBe("local");
    expect(store.scenarioDir("my-local")).toBe(localDir("my-local"));
    expect(store.scenarioSource("duplicate-invoice-payments")).toBe("repo");
    expect(store.scenarioDir("duplicate-invoice-payments")).toBe(
      repoDir("duplicate-invoice-payments")
    );
    expect(store.scenarioDir("brand-new")).toBe(repoDir("brand-new"));
  });

  it("loads the repo's copy when a local scenario has the same id", async () => {
    const scenario = await store.loadScenario("duplicate-invoice-payments");
    const seedTitle = JSON.parse(
      await readFile(
        path.join(repo, "scenarios", "duplicate-invoice-payments", "scenario.json"),
        "utf8"
      )
    ).title;
    expect(scenario.title).toBe(seedTitle);
    expect((await store.scenarioStatus("duplicate-invoice-payments")).seed).toBe("seed");
  });

  it("is never a seed, is trusted without a review and plays once validated", async () => {
    const status = await store.scenarioStatus("my-local");
    expect(status).toMatchObject({
      local: true,
      seed: "not-seed",
      review: "verified",
      playable: false,
      loadError: null,
    });
    await store.recordValidation("my-local", {
      hash: status.hash,
      runnerVersion: RUNNER_VERSION,
      result: "passed",
      mode: "strict",
      errors: [],
      at: new Date().toISOString(),
    });
    expect((await store.scenarioStatus("my-local")).playable).toBe(true);
    expect((await store.scenarioStatus("duplicate-invoice-payments")).local).toBe(false);
  });

  it("reads a local scenario's data files", async () => {
    const files = await store.readDataFiles("my-local");
    expect(files.length).toBeGreaterThan(0);
  });

  it("tolerates a missing scenarios.local folder", async () => {
    await rm(path.join(root, "scenarios.local"), { recursive: true, force: true });
    expect(await store.listScenarioIds()).toEqual(["duplicate-invoice-payments"]);
    expect(store.scenarioSource("my-local")).toBe("repo");
  });
});
