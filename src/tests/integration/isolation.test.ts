// Real-Docker isolation tests. Needs the dev executor running:
//   pnpm dev:executor   (then)   pnpm test:integration
import { existsSync } from "node:fs";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createExecutorClient } from "@/lib/executor/client";
import type { RunResult } from "../../../shared/runner.ts";

const repo = path.resolve(__dirname, "../../..");
if (existsSync(path.join(repo, ".env.local"))) process.loadEnvFile(path.join(repo, ".env.local"));

const client = createExecutorClient({
  url: process.env.FDE_SIM_EXECUTOR_URL ?? "http://127.0.0.1:3100",
  secret: process.env.FDE_SIM_EXECUTOR_SECRET,
});

const scenarioId = `zz-it-${Date.now().toString(36)}`;
const scenarioDir = path.join(repo, "scenarios", scenarioId);
const outsideDir = path.join(os.tmpdir(), `${scenarioId}-outside`);
// Docker Desktop and OrbStack file sharing can briefly serve a stale view after renames.
const settle = () => new Promise((r) => setTimeout(r, 1500));

function assistantEnvelope(result: RunResult) {
  const line = result.stdout.split("\n").find((l) => l.startsWith("__FDE_SIM_RESULT__"));
  return JSON.parse((line ?? "").slice("__FDE_SIM_RESULT__".length));
}

beforeAll(async () => {
  await mkdir(path.join(scenarioDir, "data"), { recursive: true });
  await writeFile(path.join(scenarioDir, "data", "invoices.csv"), "id,amount\n001,1.50\n002,N/A\n");
  await mkdir(outsideDir, { recursive: true });
  await writeFile(path.join(outsideDir, "secret.csv"), "s\n1\n");
  await settle();
});

afterAll(async () => {
  await rm(scenarioDir, { recursive: true, force: true });
  await rm(outsideDir, { recursive: true, force: true });
});

const part2 = (code: string, timeoutMs?: number) =>
  client.run({ type: "part2", sessionId: "it-session", scenarioId, code, timeoutMs });

describe("executor reachability", () => {
  it("answers status and the smoke test on the published dev port", async () => {
    const status = await client.status();
    expect(status.runnerVersion).toBe(status.expectedRunnerVersion);
    const smoke = await client.smoke();
    expect(smoke).toMatchObject({ ok: true, networkBlocked: true });
  });
});

describe("run container isolation", () => {
  it("blocks network, DNS, writes outside output/, host paths and app env, but runs pandas", async () => {
    const result = await part2(`
import json, os, socket
import pandas as pd
checks = {}
def attempt(name, fn):
    try:
        fn(); checks[name] = "allowed"
    except Exception:
        checks[name] = "blocked"
attempt("network", lambda: socket.create_connection(("1.1.1.1", 443), timeout=2))
attempt("dns", lambda: socket.getaddrinfo("example.com", 80))
attempt("write_data", lambda: open("data/x.csv", "w"))
attempt("write_src", lambda: open("src/x.py", "w"))
attempt("write_root", lambda: open("/etc/x", "w"))
checks["host_paths"] = [p for p in ["/Users", "/home/fde", "/app", "/scenarios", "/exec", "/var/run/docker.sock", "/secret"] if os.path.exists(p)]
checks["work"] = sorted(os.listdir("/work"))
checks["app_env"] = [k for k, v in os.environ.items() if v and (k.startswith("FDE_SIM") or "API_KEY" in k or "TOKEN" in k)]
checks["uid"] = os.getuid()
df = pd.read_csv("data/invoices.csv", dtype=str, keep_default_na=False)
os.makedirs("output", exist_ok=True)
df.to_csv("output/result.csv", index=False)
print(json.dumps(checks))
`);
    expect(result.exitCode).toBe(0);
    const checks = JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "{}");
    expect(checks).toMatchObject({
      network: "blocked",
      dns: "blocked",
      write_data: "blocked",
      write_src: "blocked",
      write_root: "blocked",
      host_paths: [],
      work: ["data", "output", "src"],
      app_env: [],
      uid: 10001,
    });
    expect(result.outputs.map((o) => o.path)).toEqual(["output/result.csv"]);
  });

  it("kills a run that writes more than 50 MB and flags it", async () => {
    const result = await part2(
      "import os\nos.makedirs('output', exist_ok=True)\nf = open('output/big.bin', 'wb')\nwhile True:\n    f.write(b'x' * 1_000_000)\n"
    );
    expect(result.killReason).toBe("disk");
    expect(result.outputTooLarge).toBe(true);
    expect(result.outputs).toEqual([]);
  });

  it("kills a run at its timeout", async () => {
    const result = await part2("while True:\n    pass\n", 3_000);
    expect(result.killReason).toBe("timeout");
    expect(result.durationMs).toBeLessThan(10_000);
  });

  it("caps stdout and flags the truncation", async () => {
    const result = await part2("print('x' * 300_000)\n");
    expect(result.stdoutTruncated).toBe(true);
    expect(result.stdout.length).toBeLessThanOrEqual(200_000);
  });
});

describe("scenario file safety", () => {
  it("rejects a symlinked data file", async () => {
    const link = path.join(scenarioDir, "data", "evil.csv");
    await symlink(path.join(outsideDir, "secret.csv"), link);
    await settle();
    try {
      await expect(part2("print(1)")).rejects.toMatchObject({ code: "scenario" });
    } finally {
      await rm(link);
      await settle();
    }
  });

  it("rejects a symlinked data folder", async () => {
    const otherId = `${scenarioId}-b`;
    const otherDir = path.join(repo, "scenarios", otherId);
    await mkdir(otherDir, { recursive: true });
    await symlink(outsideDir, path.join(otherDir, "data"));
    await settle();
    try {
      await expect(
        client.run({
          type: "part2",
          sessionId: "it-session",
          scenarioId: otherId,
          code: "print(1)",
        })
      ).rejects.toMatchObject({ code: "scenario" });
    } finally {
      await rm(otherDir, { recursive: true, force: true });
    }
  });
});

describe("assistant AST check", () => {
  const ask = (code: string) =>
    client.run({ type: "assistant", sessionId: "it-session", scenarioId, code });

  it.each([
    ["import os\nresult = 1", /import of 'os'/],
    ["import subprocess\nresult = 1", /import of 'subprocess'/],
    ["result = dfs['invoices'].__class__", /private attribute/],
    ["result = open('data/invoices.csv').read()", /'open' is not allowed/],
    [
      "import pandas as pd\nresult = pd.read_csv('data/invoices.csv')",
      /file I\/O function 'read_csv'/,
    ],
    ["dfs['invoices'].to_csv('x.csv')\nresult = 1", /file I\/O function 'to_csv'/],
    ["result = getattr(dfs, 'keys')()", /'getattr' is not allowed/],
    [
      "import pandas as pd\nresult = pd.io.common.os.listdir('.')",
      /attribute '(io|os)' is not allowed/,
    ],
    ["import numpy as np\nresult = np.lib.format.open_memmap('x')", /attribute 'open_memmap'/],
    ["exit(0)", /'exit' is not allowed/],
  ])("rejects %j", async (code, message) => {
    const envelope = assistantEnvelope(await ask(code));
    expect(envelope).toMatchObject({ status: "error", kind: "check" });
    expect(envelope.error).toMatch(message);
  });

  it("allows data-transform methods and pandas' own internal imports", async () => {
    const envelope = assistantEnvelope(
      await ask(
        "import pandas as pd\ndf = dfs['invoices']\namt = pd.to_numeric(df['amount'], errors='coerce')\nresult = int(df.assign(a=amt).groupby('id')['a'].sum().notna().sum())"
      )
    );
    expect(envelope).toMatchObject({ status: "ok", result: { type: "number", scalar: 2 } });
  });

  it("keeps values as written under the shared read convention", async () => {
    const envelope = assistantEnvelope(await ask("result = dfs['invoices'].iloc[1].tolist()"));
    expect(envelope.result.text).toContain("N/A");
    const ids = assistantEnvelope(await ask("result = dfs['invoices']['id'].iloc[0]"));
    expect(ids.result.text).toBe("'001'");
  });
});
