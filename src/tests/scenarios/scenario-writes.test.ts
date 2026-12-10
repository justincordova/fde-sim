import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let root: string;
let outside: string;
let store: typeof import("@/lib/scenarios/store");
const dir = (id: string) => path.join(root, "scenarios", id);
const key = { facts: [] } as never;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "fde-writes-"));
  outside = path.join(root, "outside");
  await mkdir(outside);
  await writeFile(path.join(outside, "keep.csv"), "precious\n");
  await writeFile(path.join(outside, "victim.txt"), "precious\n");
  process.env.FDE_SIM_SCENARIOS_DIR = path.join(root, "scenarios");
  process.env.FDE_SIM_DATA_DIR = path.join(root, "data");
  delete process.env.FDE_SIM_LOCAL_SCENARIOS_DIR;

  // A shared scenario whose data folder and answer key point outside it.
  await mkdir(dir("linked"), { recursive: true });
  await symlink(outside, path.join(dir("linked"), "data"));
  await mkdir(dir("keyed"), { recursive: true });
  await symlink(path.join(outside, "victim.txt"), path.join(dir("keyed"), "answer_key.json"));
  store = await import("@/lib/scenarios/store");
});

afterAll(async () => rm(root, { recursive: true, force: true }));

describe("scenario writes never follow links", () => {
  it("refuses a data folder that is a link, leaving its target alone", async () => {
    await expect(
      store.replaceDataFiles("linked", [{ name: "evil.csv", content: Buffer.from("x") }])
    ).rejects.toThrow("real folder");
    await expect(store.readDataFiles("linked")).rejects.toThrow("real folder");
    expect(await readFile(path.join(outside, "keep.csv"), "utf8")).toBe("precious\n");
  });

  it("replaces a linked answer_key.json instead of writing through it", async () => {
    await store.writeAnswerKey("keyed", key);
    expect(await readFile(path.join(outside, "victim.txt"), "utf8")).toBe("precious\n");
    expect(await readFile(path.join(dir("keyed"), "answer_key.json"), "utf8")).toContain("facts");
  });
});
