import { execFileSync } from "node:child_process";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readRegularFile, readRegularJsonIfExists } from "@/lib/fs/atomic";

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "fde-regular-"));
  await writeFile(path.join(dir, "a.json"), '{"ok":true}');
  await writeFile(path.join(dir, "big.csv"), "x".repeat(2048));
  await symlink(path.join(dir, "a.json"), path.join(dir, "link.json"));
  execFileSync("mkfifo", [path.join(dir, "pipe.csv")]);
});

afterAll(async () => rm(dir, { recursive: true, force: true }));

describe("readRegularFile", () => {
  it("reads a regular file", async () => {
    expect(await readRegularFile(path.join(dir, "a.json"), 1024)).toBe('{"ok":true}');
    expect(await readRegularJsonIfExists(path.join(dir, "a.json"))).toEqual({ ok: true });
  });

  it("refuses a symlink, a FIFO and a file over the cap, without hanging", async () => {
    await expect(readRegularFile(path.join(dir, "link.json"), 1024)).rejects.toThrow(
      "must be a regular file"
    );
    await expect(readRegularFile(path.join(dir, "pipe.csv"), 1024)).rejects.toThrow(
      "must be a regular file"
    );
    await expect(readRegularFile(path.join(dir, "big.csv"), 1024)).rejects.toThrow("larger than");
  });

  it("returns null for a missing JSON file", async () => {
    expect(await readRegularJsonIfExists(path.join(dir, "nope.json"))).toBeNull();
  });
});
