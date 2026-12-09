import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contentHash, hashedFileList } from "@/lib/scenarios/hash";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "fde-hash-"));
  await mkdir(path.join(dir, "data"));
  await writeFile(path.join(dir, "scenario.json"), '{"a":1}\n');
  await writeFile(path.join(dir, "generate_data.py"), "x = 1\n");
  await writeFile(path.join(dir, "solution.py"), "y = 2\n");
  await writeFile(path.join(dir, "answer_key.json"), "{}\n");
  await writeFile(path.join(dir, "data", "b.csv"), "b\n1\n");
  await writeFile(path.join(dir, "data", "a.csv"), "a\n1\n");
});

afterEach(async () => rm(dir, { recursive: true, force: true }));

describe("contentHash", () => {
  it("covers a fixed, sorted file list", async () => {
    expect(await hashedFileList(dir)).toEqual([
      "answer_key.json",
      "data/a.csv",
      "data/b.csv",
      "generate_data.py",
      "scenario.json",
      "solution.py",
      "solution_tool.py",
    ]);
  });

  it("ignores stray files like .DS_Store and editor swap files", async () => {
    const before = await contentHash(dir);
    await writeFile(path.join(dir, ".DS_Store"), "junk");
    await writeFile(path.join(dir, "data", ".a.csv.swp"), "junk");
    await writeFile(path.join(dir, "notes.md"), "junk");
    expect(await contentHash(dir)).toBe(before);
  });

  it("normalizes line endings", async () => {
    const before = await contentHash(dir);
    await writeFile(path.join(dir, "solution.py"), "y = 2\r\n");
    expect(await contentHash(dir)).toBe(before);
  });

  it("changes when any covered file changes", async () => {
    const before = await contentHash(dir);
    await writeFile(path.join(dir, "data", "a.csv"), "a\n2\n");
    expect(await contentHash(dir)).not.toBe(before);
  });
});
