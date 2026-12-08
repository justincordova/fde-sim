// Prints "<uid> <gid> <source>" for the app entrypoint. Runs as root.
import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { decideRuntimeUid, PROBE_GID, PROBE_UID } from "./runtime-uid.ts";

const dataDir = process.env.FDE_SIM_DATA_DIR ?? "/app/data";
const stats = statSync(dataDir);

const result = decideRuntimeUid({
  overrideUid: process.env.FDE_SIM_UID,
  overrideGid: process.env.FDE_SIM_GID,
  ownerUid: stats.uid,
  ownerGid: stats.gid,
  probe: () => {
    const probeFile = `${dataDir}/.fde-sim-write-probe-${process.pid}`;
    const run = spawnSync(
      "setpriv",
      [
        `--reuid=${PROBE_UID}`,
        `--regid=${PROBE_GID}`,
        "--clear-groups",
        "sh",
        "-c",
        'touch "$1" && rm -f "$1"',
        "probe",
        probeFile,
      ],
      { stdio: "ignore" }
    );
    return run.status === 0;
  },
});

process.stdout.write(`${result.uid} ${result.gid} ${result.source}\n`);
