import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  readHiddenFactIds,
  readScenarioData,
  readScenarioFile,
  ScenarioFileError,
} from "../../../executor/src/scenario-files.ts";

let root: string;
let outside: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "fde-scen-"));
  outside = await mkdtemp(path.join(os.tmpdir(), "fde-outside-"));
  await mkdir(path.join(root, "good", "data"), { recursive: true });
  await writeFile(path.join(root, "good", "data", "invoices.csv"), "id\n1\n");
  await writeFile(path.join(root, "good", "solution.py"), "print(1)\n");
  await writeFile(
    path.join(root, "good", "scenario.json"),
    JSON.stringify({ hiddenFacts: [{ id: "trim_names" }, { id: "fx" }] })
  );
  await writeFile(path.join(outside, "secret.csv"), "s\n1\n");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe("scenario file reads", () => {
  it("reads regular files and data CSVs", async () => {
    expect((await readScenarioFile(root, "good", "solution.py")).toString()).toBe("print(1)\n");
    const data = await readScenarioData(root, "good");
    expect(data.map((f) => f.name)).toEqual(["invoices.csv"]);
    expect(await readHiddenFactIds(root, "good")).toEqual(["trim_names", "fx"]);
  });

  it("rejects a symlinked data file", async () => {
    await symlink(path.join(outside, "secret.csv"), path.join(root, "good", "data", "evil.csv"));
    await expect(readScenarioData(root, "good")).rejects.toThrow(/symlinks are not allowed/);
  });

  it("rejects a symlinked data folder", async () => {
    await mkdir(path.join(root, "bad"));
    await symlink(outside, path.join(root, "bad", "data"));
    await expect(readScenarioData(root, "bad")).rejects.toThrow(
      /symlinks are not allowed: bad\/data/
    );
  });

  it("rejects a symlinked scenario folder", async () => {
    await symlink(path.join(root, "good"), path.join(root, "alias"));
    await expect(readScenarioFile(root, "alias", "solution.py")).rejects.toThrow(ScenarioFileError);
  });

  it("rejects a symlinked script", async () => {
    await symlink(path.join(outside, "secret.csv"), path.join(root, "good", "generate_data.py"));
    await expect(readScenarioFile(root, "good", "generate_data.py")).rejects.toThrow(/symlinks/);
  });

  it("rejects path traversal in names", async () => {
    await expect(readScenarioFile(root, "good", "../good/solution.py")).rejects.toThrow(
      ScenarioFileError
    );
    await expect(readScenarioFile(root, "../x", "solution.py")).rejects.toThrow(ScenarioFileError);
  });
});
