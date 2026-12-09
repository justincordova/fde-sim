// The assistant's `dfs`, the scripts' `load_csv` and the app's data previews must read
// every scenario CSV identically. Needs the dev executor running.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/csv";
import { createExecutorClient } from "@/lib/executor/client";

const repo = path.resolve(__dirname, "../../..");
if (existsSync(path.join(repo, ".env.local"))) process.loadEnvFile(path.join(repo, ".env.local"));

const client = createExecutorClient({
  url: process.env.FDE_SIM_EXECUTOR_URL ?? "http://127.0.0.1:3100",
  secret: process.env.FDE_SIM_EXECUTOR_SECRET,
});

const seeds = ["duplicate-invoice-payments", "vendor-master-cleanup", "bank-to-gl-reconciliation"];

const PROBE = `
import json, sys
sys.path.insert(0, "/opt/fde-sim")
import run_assistant, run_script
dfs = run_assistant.load_dfs()
out = {}
for name, df in dfs.items():
    same = run_script.load_csv(name).equals(df)
    out[name] = {"same": bool(same), "columns": list(df.columns), "rows": df.values.tolist()}
sys.__stdout__.write("PROBE:" + json.dumps(out) + "\\n")
`;

describe.each(seeds)("shared read convention: %s", (scenarioId) => {
  it("dfs, load_csv and the preview parser produce identical tables", async () => {
    // A tests run imports server.py, so the probe runs as module-level code.
    const result = await client.run({
      type: "tests",
      suite: "sample",
      sessionId: "it-read",
      scenarioId,
      code: PROBE,
    });
    expect(result.exitCode).toBe(0);
    const line = result.stdout.split("\n").find((l) => l.startsWith("PROBE:")) ?? "PROBE:{}";
    const python = JSON.parse(line.slice("PROBE:".length)) as Record<
      string,
      { same: boolean; columns: string[]; rows: string[][] }
    >;
    const dataDir = path.join(repo, "scenarios", scenarioId, "data");
    const files = readdirSync(dataDir).filter((f) => f.endsWith(".csv"));
    expect(Object.keys(python).sort()).toEqual(files.map((f) => f.replace(/\.csv$/, "")).sort());
    for (const file of files) {
      const name = file.replace(/\.csv$/, "");
      const preview = parseCsv(readFileSync(path.join(dataDir, file), "utf8"));
      expect(python[name]?.same).toBe(true);
      expect(python[name]?.columns).toEqual(preview.header);
      expect(python[name]?.rows).toEqual(preview.rows);
    }
  });
});
