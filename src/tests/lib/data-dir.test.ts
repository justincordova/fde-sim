import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { privatizeDataDir } from "@/lib/fs/data-dir";

const roots: string[] = [];
afterAll(async () => Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))));

describe("privatizeDataDir", () => {
  it("creates a missing data folder, or tightens an existing one, to 0700", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "fde-data-"));
    roots.push(root);
    const fresh = path.join(root, "fresh");
    await privatizeDataDir(fresh);
    expect((await stat(fresh)).mode & 0o777).toBe(0o700);
    const loose = path.join(root, "loose");
    await mkdir(loose, { mode: 0o755 });
    await privatizeDataDir(loose);
    expect((await stat(loose)).mode & 0o777).toBe(0o700);
  });
});
