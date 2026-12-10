// Real-Docker isolation tests. Needs the dev executor running:
//   pnpm dev:executor   (then)   pnpm test:integration
import { existsSync } from "node:fs";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createExecutorClient } from "@/lib/executor/client";
import { parseToolEnvelope } from "@/lib/grading/tool-compare";
import { LIMITS, type RunResult } from "../../../shared/runner.ts";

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
  await writeFile(
    path.join(scenarioDir, "scenario.json"),
    JSON.stringify({
      tool: {
        name: "total",
        params: [{ name: "invoices", file: "invoices" }],
        cases: [
          { name: "sample_first", sample: true, rows: { invoices: ["001"] } },
          { name: "sample_missing", sample: true, rows: { invoices: ["999"] } },
          { name: "hidden_all", rows: { invoices: "all" } },
        ],
      },
    })
  );
  // Writes far more than 50 MB through write_csv, to check the executor's disk limit.
  await writeFile(
    path.join(scenarioDir, "generate_data.py"),
    "import pandas as pd\nfor i in range(40):\n    write_csv(pd.DataFrame({'a': ['x' * 1000] * 5000}), f'big{i}')\n"
  );
  await mkdir(outsideDir, { recursive: true });
  await writeFile(path.join(outsideDir, "secret.csv"), "s\n1\n");
  await settle();
});

afterAll(async () => {
  await rm(scenarioDir, { recursive: true, force: true });
  await rm(outsideDir, { recursive: true, force: true });
});

/** Candidate code runs when the tests run imports server.py, so module-level code runs first. */
const tests = (code: string, timeoutMs?: number, suite: "sample" | "hidden" = "sample") =>
  client.run({ type: "tests", suite, sessionId: "it-session", scenarioId, code, timeoutMs });

describe("executor reachability", () => {
  it("answers status and the smoke test on the published dev port", async () => {
    const status = await client.status();
    expect(status.runnerVersion).toBe(status.expectedRunnerVersion);
    const smoke = await client.smoke();
    expect(smoke).toMatchObject({ ok: true, networkBlocked: true });
  });
});

describe("run container isolation", () => {
  it("blocks network, DNS, writes, host paths and app env, but runs pandas and mcp", async () => {
    const result = await tests(`
import json, os, socket, sys
import pandas as pd
from mcp.server.fastmcp import FastMCP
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
checks["src"] = sorted(os.listdir("/work/src"))
checks["app_env"] = [k for k, v in os.environ.items() if v and (k.startswith("FDE_SIM") or "API_KEY" in k or "TOKEN" in k)]
checks["uid"] = os.getuid()
checks["rows"] = len(pd.read_csv("data/invoices.csv", dtype=str, keep_default_na=False))
sys.__stdout__.write("CHECKS:" + json.dumps(checks) + "\\n")
mcp = FastMCP("it")
@mcp.tool()
def total(invoices: list[dict]) -> dict:
    return {"ids": [r["id"] for r in invoices]}
`);
    expect(result.exitCode).toBe(0);
    const line = result.stdout.split("\n").find((l) => l.startsWith("CHECKS:")) ?? "CHECKS:{}";
    expect(JSON.parse(line.slice("CHECKS:".length))).toMatchObject({
      network: "blocked",
      dns: "blocked",
      write_data: "blocked",
      write_src: "blocked",
      write_root: "blocked",
      host_paths: [],
      work: ["data", "src"],
      src: ["cases.json", "server.py"],
      app_env: [],
      uid: 10001,
      rows: 2,
    });
    expect(result.outputs).toEqual([]);
  });

  it("calls the tool per case with rows picked by the first column, as text", async () => {
    const code =
      "def total(invoices):\n    return {'ids': [r['id'] for r in invoices], 'amounts': [r['amount'] for r in invoices]}\n";
    const sample = parseToolEnvelope((await tests(code)).stdout);
    expect(sample?.lint?.message).toBe("No syntax errors");
    expect(sample?.cases).toEqual([
      {
        name: "sample_first",
        status: "ok",
        result: { ids: ["001"], amounts: ["1.50"] },
        error: null,
      },
      {
        name: "sample_missing",
        status: "setup",
        result: null,
        error: "invoices: no rows in invoices.csv with id 999",
      },
    ]);
    const hidden = parseToolEnvelope((await tests(code, undefined, "hidden")).stdout);
    expect(hidden?.cases.map((c) => c.result)).toEqual([
      { ids: ["001", "002"], amounts: ["1.50", "N/A"] },
    ]);
  });

  it("never runs the main block, converts Decimals and reports exceptions with their line", async () => {
    const code = [
      "from decimal import Decimal",
      "def total(invoices):",
      "    if any(r['id'] == '002' for r in invoices):",
      "        raise ValueError('bad row')",
      "    return {'sum': Decimal('1.505'), 'ids': {'b', 'a'}}",
      "if __name__ == '__main__':",
      "    raise SystemExit('main ran')",
    ].join("\n");
    const envelope = parseToolEnvelope((await tests(code, undefined, "hidden")).stdout);
    expect(envelope?.importError).toBeNull();
    expect(envelope?.cases[0]).toMatchObject({
      status: "error",
      error: "Line 4: ValueError: bad row",
    });
    const first = parseToolEnvelope((await tests(code)).stdout);
    expect(first?.cases[0]?.result).toEqual({ sum: 1.505, ids: ["a", "b"] });
  });

  it("reports the lint error and fails every case when server.py doesn't compile", async () => {
    const envelope = parseToolEnvelope((await tests("def total(:\n    pass\n")).stdout);
    expect(envelope?.lint).toMatchObject({ ok: false, line: 1 });
    expect(envelope?.cases.every((c) => c.status === "error")).toBe(true);
    const lint = await client.run({
      type: "lint",
      sessionId: "it-session",
      scenarioId,
      code: "x = 1\n  y = 2\n",
    });
    expect(parseToolEnvelope(lint.stdout)?.lint).toMatchObject({ ok: false, line: 2 });
  });

  it("times out one slow case without losing the others", async () => {
    const code =
      "def total(invoices):\n    while invoices[0]['id'] == '001':\n        pass\n    return {}\n";
    const envelope = parseToolEnvelope((await tests(code)).stdout);
    expect(envelope?.cases[0]).toMatchObject({ status: "timeout" });
  });

  it("converts numpy arrays and fails only the case whose result can't become JSON", async () => {
    const code = [
      "import numpy as np",
      "def total(invoices):",
      "    if len(invoices) == 1:",
      "        return {'ids': np.array([1, 2])}",
      "    loop = []",
      "    loop.append(loop)",
      "    return {'loop': loop}",
    ].join("\n");
    const sample = parseToolEnvelope((await tests(code)).stdout);
    expect(sample?.cases[0]).toMatchObject({ status: "ok", result: { ids: [1, 2] } });
    const hidden = parseToolEnvelope((await tests(code, undefined, "hidden")).stdout);
    expect(hidden?.cases[0]).toMatchObject({ status: "error" });
    expect(hidden?.cases[0]?.error).toContain("can't be turned into JSON");
  });

  it("survives an exception whose text never ends, and refuses huge arrays", async () => {
    const code = [
      "import numpy as np",
      "class Odd(Exception):",
      "    def __str__(self):",
      "        while True:",
      "            pass",
      "def total(invoices):",
      "    if len(invoices) == 1:",
      "        raise Odd()",
      "    return {'big': np.zeros(100_000)}",
    ].join("\n");
    const sample = parseToolEnvelope((await tests(code)).stdout);
    expect(sample?.cases[0]).toMatchObject({ status: "error", error: "Odd" });
    const hidden = parseToolEnvelope((await tests(code, undefined, "hidden")).stdout);
    expect(hidden?.cases[0]?.error).toContain("too large");
  });

  it("still times out a tool that swallows the timeout", async () => {
    const code = [
      "def total(invoices):",
      "    while invoices[0]['id'] == '001':",
      "        try:",
      "            pass",
      "        except BaseException:",
      "            pass",
      "    return {}",
    ].join("\n");
    const envelope = parseToolEnvelope((await tests(code)).stdout);
    expect(envelope?.cases[0]).toMatchObject({ status: "timeout" });
  });

  it("kills a run that writes more than 50 MB and flags it", async () => {
    const result = await client.run({ type: "generate", sessionId: "it-session", scenarioId });
    expect(result.killReason).toBe("disk");
    expect(result.outputTooLarge).toBe(true);
    expect(result.outputs).toEqual([]);
  });

  it("kills a run at its timeout", async () => {
    const result = await tests("while True:\n    pass\n", 3_000);
    expect(result.killReason).toBe("timeout");
    expect(result.durationMs).toBeLessThan(10_000);
  });

  it("caps stdout and flags the truncation", async () => {
    const result = await tests("import sys\nsys.__stdout__.write('x' * 300_000)\n");
    expect(result.stdoutTruncated).toBe(true);
    expect(result.stdout.length).toBeLessThanOrEqual(200_000);
  });

  it("runs with no capabilities, no privilege gain, a read-only root and the resource limits", async () => {
    const result = await tests(`
import json, os, resource, subprocess, sys
checks = {}
status = dict(l.split(":", 1) for l in open("/proc/self/status").read().splitlines() if ":" in l)
checks["cap_eff"] = status["CapEff"].strip()
checks["cap_bnd"] = status["CapBnd"].strip()
checks["no_new_privs"] = status["NoNewPrivs"].strip()
root = [l.split() for l in open("/proc/self/mounts") if l.split()[1] == "/"][0]
checks["root_ro"] = "ro" in root[3].split(",")
tmp = [l.split() for l in open("/proc/self/mounts") if l.split()[1] == "/tmp"][0]
checks["tmp_noexec"] = "noexec" in tmp[3].split(",")
checks["nofile"] = resource.getrlimit(resource.RLIMIT_NOFILE)[1]
checks["fsize"] = resource.getrlimit(resource.RLIMIT_FSIZE)[1]
def cgroup(name):
    try:
        return open("/sys/fs/cgroup/" + name).read().strip()
    except OSError:
        return None
checks["memory_max"] = cgroup("memory.max")
checks["pids_max"] = cgroup("pids.max")
sys.__stdout__.write("LIMITS:" + json.dumps(checks) + "\\n")
`);
    const line = result.stdout.split("\n").find((l) => l.startsWith("LIMITS:")) ?? "LIMITS:{}";
    const checks = JSON.parse(line.slice("LIMITS:".length));
    expect(checks).toMatchObject({
      cap_eff: "0000000000000000",
      cap_bnd: "0000000000000000",
      no_new_privs: "1",
      root_ro: true,
      tmp_noexec: true,
      nofile: 1024,
      fsize: LIMITS.maxWritableBytes,
    });
    // cgroup v2 hosts expose the limits inside the container; v1 hosts may not.
    if (checks.memory_max !== null) expect(checks.memory_max).toBe(String(1024 ** 3));
    if (checks.pids_max !== null) expect(checks.pids_max).toBe("128");
  });

  it("leaves no run container behind after a timeout", async () => {
    await tests("while True:\n    pass\n", 2_000);
    const { execFileSync } = await import("node:child_process");
    const left = execFileSync(
      "docker",
      ["ps", "-aq", "--filter", "label=fde-sim.session=it-session"],
      { encoding: "utf8" }
    ).trim();
    expect(left).toBe("");
  });
});

describe("scenario file safety", () => {
  it("rejects a symlinked data file", async () => {
    const link = path.join(scenarioDir, "data", "evil.csv");
    await symlink(path.join(outsideDir, "secret.csv"), link);
    await settle();
    try {
      await expect(tests("print(1)")).rejects.toMatchObject({ code: "scenario" });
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
          type: "tests",
          suite: "sample",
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
