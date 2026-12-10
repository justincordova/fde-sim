import { EXEC_VOLUME, LIMITS, RUNNER_IMAGE, type RunType } from "../../shared/runner.ts";

/** Job sub-folders that a run type mounts, and whether each is writable. Mirrors the spec's Code isolation table. */
export const MOUNTS: Record<
  RunType,
  ReadonlyArray<{ dir: "src" | "data" | "output"; writable: boolean }>
> = {
  assistant: [
    { dir: "src", writable: false },
    { dir: "data", writable: false },
  ],
  generate: [
    { dir: "src", writable: false },
    { dir: "data", writable: true },
  ],
  solution: [
    { dir: "src", writable: false },
    { dir: "data", writable: false },
    { dir: "output", writable: true },
  ],
  reference: [
    { dir: "src", writable: false },
    { dir: "data", writable: false },
  ],
  tests: [
    { dir: "src", writable: false },
    { dir: "data", writable: false },
  ],
  lint: [{ dir: "src", writable: false }],
};

export function writableDirs(type: RunType): Array<"data" | "output"> {
  return MOUNTS[type].filter((m) => m.writable).map((m) => m.dir as "data" | "output");
}

function pythonCommand(type: RunType, naiveFactId: string | undefined): string[] {
  switch (type) {
    case "assistant":
      return ["python", "/opt/fde-sim/run_assistant.py"];
    case "generate":
      return ["python", "/opt/fde-sim/run_script.py", "generate"];
    case "solution":
      return [
        "python",
        "/opt/fde-sim/run_script.py",
        "solution",
        ...(naiveFactId ? [naiveFactId] : []),
      ];
    case "reference":
      return ["python", "/opt/fde-sim/run_tool.py", "reference"];
    case "tests":
      return ["python", "/opt/fde-sim/run_tool.py", "tests"];
    case "lint":
      return ["python", "/opt/fde-sim/run_tool.py", "lint"];
  }
}

export interface RunArgsInput {
  jobId: string;
  type: RunType;
  sessionId: string;
  timeoutMs: number;
  naiveFactId?: string;
}

export function containerName(jobId: string): string {
  return `fde-sim-job-${jobId}`;
}

function hardenedRunPrefix(jobId: string): string[] {
  return [
    "run",
    "--rm",
    // Never pull: a missing image must fail, not fetch something from a registry.
    "--pull",
    "never",
    "--name",
    containerName(jobId),
    "--network",
    "none",
    "--read-only",
    "--tmpfs",
    `/tmp:rw,nosuid,nodev,size=${LIMITS.tmpfsSize}`,
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    String(LIMITS.pidsLimit),
    "--memory",
    LIMITS.memory,
    // Equal to --memory, so the container gets no extra swap.
    "--memory-swap",
    LIMITS.memory,
    "--cpus",
    LIMITS.cpus,
    "--user",
    `${LIMITS.runUid}:${LIMITS.runGid}`,
    // A per-file size cap stops a run filling the job volume between the executor's disk checks.
    "--ulimit",
    `fsize=${LIMITS.maxWritableBytes}`,
    "--ulimit",
    "nofile=1024",
    "--label",
    `fde-sim.job=${jobId}`,
  ];
}

/** Builds the full `docker run` argument list. Everything here is derived from the run type. */
export function buildRunArgs({
  jobId,
  type,
  sessionId,
  timeoutMs,
  naiveFactId,
}: RunArgsInput): string[] {
  const backstopSeconds = Math.ceil(timeoutMs / 1000) + 5;
  const mounts = MOUNTS[type].flatMap(({ dir, writable }) => [
    "--mount",
    [
      "type=volume",
      `src=${EXEC_VOLUME}`,
      `dst=/work/${dir}`,
      `volume-subpath=jobs/${jobId}/${dir}`,
      ...(writable ? [] : ["readonly"]),
    ].join(","),
  ]);

  return [
    ...hardenedRunPrefix(jobId),
    "--workdir",
    "/work",
    "--label",
    `fde-sim.session=${sessionId}`,
    "--label",
    `fde-sim.type=${type}`,
    ...mounts,
    RUNNER_IMAGE,
    "timeout",
    "-s",
    "KILL",
    String(backstopSeconds),
    ...pythonCommand(type, naiveFactId),
  ];
}

/** Fixed smoke test: pandas imports and the network is unreachable. Takes no input. */
export function buildSmokeArgs(jobId: string): string[] {
  return [
    ...hardenedRunPrefix(jobId),
    "--label",
    "fde-sim.type=smoke",
    RUNNER_IMAGE,
    "timeout",
    "-s",
    "KILL",
    "20",
    "python",
    "/opt/fde-sim/smoke.py",
  ];
}
