// Works out the uid:gid the app runs as, so files it writes into the mounted
// `data/` and `scenarios/` folders are owned by the host user.

export const PROBE_UID = 10001;
export const PROBE_GID = 10001;

export type UidSource = "override" | "owner" | "probe" | "probe-failed";

export interface RuntimeUid {
  uid: number;
  gid: number;
  source: UidSource;
}

function parseId(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export interface UidInputs {
  overrideUid?: string;
  overrideGid?: string;
  ownerUid: number;
  ownerGid: number;
  /** Only consulted when the mount appears root-owned. */
  probe: () => boolean;
}

/**
 * - FDE_SIM_UID / FDE_SIM_GID always win.
 * - A mount not owned by root (standard Linux): use its owner.
 * - A root-owned mount: if 10001 can write to it, the platform remaps ownership
 *   (OrbStack, Docker Desktop), so use 10001. Otherwise report the failure.
 */
export function decideRuntimeUid(inputs: UidInputs): RuntimeUid {
  const overrideUid = parseId(inputs.overrideUid);
  if (overrideUid !== null) {
    return {
      uid: overrideUid,
      gid: parseId(inputs.overrideGid) ?? overrideUid,
      source: "override",
    };
  }
  if (inputs.ownerUid !== 0) {
    return { uid: inputs.ownerUid, gid: inputs.ownerGid, source: "owner" };
  }
  return inputs.probe()
    ? { uid: PROBE_UID, gid: PROBE_GID, source: "probe" }
    : { uid: PROBE_UID, gid: PROBE_GID, source: "probe-failed" };
}
