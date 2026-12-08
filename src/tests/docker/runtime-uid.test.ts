import { describe, expect, it, vi } from "vitest";
import { decideRuntimeUid } from "../../../docker/app/runtime-uid.ts";

describe("decideRuntimeUid", () => {
  it("uses the mount owner when it isn't root, without probing", () => {
    const probe = vi.fn(() => true);
    expect(decideRuntimeUid({ ownerUid: 1000, ownerGid: 1000, probe })).toEqual({
      uid: 1000,
      gid: 1000,
      source: "owner",
    });
    expect(probe).not.toHaveBeenCalled();
  });

  it("uses 10001 when a root-owned mount passes the write probe", () => {
    expect(decideRuntimeUid({ ownerUid: 0, ownerGid: 0, probe: () => true })).toEqual({
      uid: 10001,
      gid: 10001,
      source: "probe",
    });
  });

  it("reports a failed probe instead of starting silently broken", () => {
    expect(decideRuntimeUid({ ownerUid: 0, ownerGid: 0, probe: () => false }).source).toBe(
      "probe-failed"
    );
  });

  it("lets FDE_SIM_UID and FDE_SIM_GID override detection", () => {
    const probe = vi.fn(() => false);
    expect(
      decideRuntimeUid({ overrideUid: "1500", overrideGid: "20", ownerUid: 0, ownerGid: 0, probe })
    ).toEqual({
      uid: 1500,
      gid: 20,
      source: "override",
    });
    expect(decideRuntimeUid({ overrideUid: "1500", ownerUid: 0, ownerGid: 0, probe }).gid).toBe(
      1500
    );
    expect(probe).not.toHaveBeenCalled();
  });

  it("ignores an empty or invalid override", () => {
    expect(
      decideRuntimeUid({ overrideUid: "", ownerUid: 501, ownerGid: 20, probe: () => true }).source
    ).toBe("owner");
    expect(
      decideRuntimeUid({ overrideUid: "abc", ownerUid: 501, ownerGid: 20, probe: () => true })
        .source
    ).toBe("owner");
  });
});
