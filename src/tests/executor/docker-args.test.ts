import { describe, expect, it } from "vitest";
import { buildRunArgs, buildSmokeArgs } from "../../../executor/src/docker-args.ts";
import { RUN_TYPES, RUNNER_IMAGE } from "../../../shared/runner.ts";

const HARDENING = [
  ["--network", "none"],
  ["--cap-drop", "ALL"],
  ["--security-opt", "no-new-privileges"],
  ["--user", "10001:10001"],
  ["--pids-limit", "128"],
  ["--memory", "1g"],
  ["--memory-swap", "1g"],
  ["--pull", "never"],
  ["--cpus", "1"],
  ["--ulimit", "fsize=52428800"],
  ["--ulimit", "nofile=1024"],
];

function hasPair(args: string[], flag: string, value: string) {
  return args.some((arg, i) => arg === flag && args[i + 1] === value);
}

function mountsOf(args: string[]) {
  return args.flatMap((arg, i) => (arg === "--mount" ? [args[i + 1] as string] : []));
}

describe("buildRunArgs", () => {
  it.each(RUN_TYPES)("applies every hardening flag to %s runs", (type) => {
    const args = buildRunArgs({ jobId: "j1", type, sessionId: "s1", timeoutMs: 10_000 });
    for (const [flag, value] of HARDENING)
      expect(hasPair(args, flag as string, value as string)).toBe(true);
    expect(args).toContain("--read-only");
    expect(args).toContain("--rm");
    expect(args.some((a) => a.startsWith("/tmp:rw,nosuid,nodev,size="))).toBe(true);
    expect(hasPair(args, "--label", "fde-sim.job=j1")).toBe(true);
    expect(hasPair(args, "--label", "fde-sim.session=s1")).toBe(true);
    expect(hasPair(args, "--label", `fde-sim.type=${type}`)).toBe(true);
    expect(args).not.toContain("--privileged");
    expect(args.some((a) => a === "-v" || a === "--volume" || a === "-e" || a === "--env")).toBe(
      false
    );
  });

  it("mounts only job sub-folders of the exec volume, matching the isolation table", () => {
    const expected: Record<string, string[]> = {
      assistant: ["src:ro", "data:ro"],
      generate: ["src:ro", "data:rw"],
      solution: ["src:ro", "data:ro", "output:rw"],
      reference: ["src:ro", "data:ro"],
      tests: ["src:ro", "data:ro"],
      lint: ["src:ro"],
    };
    for (const type of RUN_TYPES) {
      const mounts = mountsOf(
        buildRunArgs({ jobId: "j1", type, sessionId: "s1", timeoutMs: 10_000 })
      );
      const summary = mounts.map((m) => {
        expect(m).toContain("type=volume");
        expect(m).toContain("src=fde-sim-exec");
        const dir = /dst=\/work\/(\w+)/.exec(m)?.[1];
        expect(m).toContain(`volume-subpath=jobs/j1/${dir}`);
        return `${dir}:${m.endsWith(",readonly") ? "ro" : "rw"}`;
      });
      expect(summary).toEqual(expected[type]);
    }
  });

  it("wraps the command in an in-container timeout backstop", () => {
    const args = buildRunArgs({ jobId: "j1", type: "tests", sessionId: "s1", timeoutMs: 30_000 });
    const imageAt = args.indexOf(RUNNER_IMAGE);
    expect(args.slice(imageAt + 1)).toEqual([
      "timeout",
      "-s",
      "KILL",
      "35",
      "python",
      "/opt/fde-sim/run_tool.py",
      "tests",
    ]);
  });

  it("passes the naive fact id to solution runs only as an argument", () => {
    const args = buildRunArgs({
      jobId: "j1",
      type: "solution",
      sessionId: "s1",
      timeoutMs: 60_000,
      naiveFactId: "trim_names",
    });
    expect(args.slice(-4)).toEqual([
      "python",
      "/opt/fde-sim/run_script.py",
      "solution",
      "trim_names",
    ]);
  });
});

describe("buildSmokeArgs", () => {
  it("runs the fixed smoke script with no mounts", () => {
    const args = buildSmokeArgs("j2");
    expect(mountsOf(args)).toEqual([]);
    expect(hasPair(args, "--network", "none")).toBe(true);
    expect(args.at(-1)).toBe("/opt/fde-sim/smoke.py");
  });
});
