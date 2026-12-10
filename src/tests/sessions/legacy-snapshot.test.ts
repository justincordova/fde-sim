import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const fixture = path.resolve(__dirname, "../fixtures/legacy-scenario-v1.json");
let root: string;
let store: typeof import("@/lib/sessions/store");

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "fde-legacy-"));
  process.env.FDE_SIM_DATA_DIR = path.join(root, "data");
  store = await import("@/lib/sessions/store");
});

afterAll(async () => rm(root, { recursive: true, force: true }));

describe("sessions saved before Part 2 tools", () => {
  it("still show their scenario, with an empty tool spec, instead of failing", async () => {
    const id = "20261201-120000-duplicate-invoice-payments";
    const snapshot = path.join(store.sessionDir(id), "scenario-snapshot");
    await mkdir(snapshot, { recursive: true });
    await copyFile(fixture, path.join(snapshot, "scenario.json"));

    await expect(store.loadScenarioSnapshot(id)).rejects.toThrow();
    const scenario = await store.loadPublicSnapshot(id, "duplicate-invoice-payments");
    expect(scenario.title).toBe("Duplicate invoice payments");
    expect(scenario.track).toBe("assessment");
    expect(scenario.tool.todos).toEqual([]);
    expect(JSON.stringify(scenario)).not.toMatch(/hiddenFacts|dontKnow|rubricWeights/);
  });

  it("still says a missing session doesn't exist", async () => {
    await expect(store.loadPublicSnapshot("20261201-120000-nope", "nope")).rejects.toThrow();
  });
});
