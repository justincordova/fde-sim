import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let root: string;
let grading: typeof import("@/lib/grading/service");
let grades: string;
const id = "20261210-120000-team-lunch";

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "fde-grades-"));
  process.env.FDE_SIM_DATA_DIR = path.join(root, "data");
  const store = await import("@/lib/sessions/store");
  grading = await import("@/lib/grading/service");
  grades = path.join(store.sessionDir(id), "grades");
  await mkdir(grades, { recursive: true });
});

afterAll(async () => rm(root, { recursive: true, force: true }));

describe("grade files", () => {
  it("skips a damaged latest version and still shows the newest valid grade", async () => {
    await writeFile(path.join(grades, "1.json"), JSON.stringify({ n: 1 }));
    await writeFile(path.join(grades, "2.json"), '{"n": 2, "trunc');
    expect(await grading.listGradeVersions(id)).toEqual([1, 2]);
    expect((await grading.readGrade(id))?.n).toBe(1);
    expect(await grading.readGrade(id, 2)).toBeNull();
    expect((await grading.readGrade(id, 1))?.n).toBe(1);
  });
});
