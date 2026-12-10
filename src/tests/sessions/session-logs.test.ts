import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let root: string;
let store: typeof import("@/lib/sessions/store");
const id = "20261210-120000-team-lunch";

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "fde-logs-"));
  process.env.FDE_SIM_DATA_DIR = path.join(root, "data");
  store = await import("@/lib/sessions/store");
  await mkdir(store.sessionDir(id), { recursive: true });
});

afterAll(async () => rm(root, { recursive: true, force: true }));

describe("session logs", () => {
  it("keeps the next entry after a torn line left by a crash mid-append", async () => {
    await writeFile(path.join(store.sessionDir(id), "client.jsonl"), '{"a":1}\n{"role":"us');
    await store.appendLog(id, "client", { b: 2 });
    await store.appendLog(id, "client", { c: 3 });
    expect(await store.readLog(id, "client")).toEqual([{ a: 1 }, { b: 2 }, { c: 3 }]);
  });

  it("appends to a missing or empty log without a blank first line", async () => {
    await store.appendLog(id, "coach", { x: 1 });
    expect(await store.readLog(id, "coach")).toEqual([{ x: 1 }]);
  });
});
