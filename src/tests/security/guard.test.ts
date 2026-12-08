import { describe, expect, it } from "vitest";
import { checkHostAndOrigin, checkLaunchToken, getLaunchToken } from "@/lib/security/guard";

describe("checkHostAndOrigin", () => {
  it.each(["127.0.0.1:3000", "localhost:3000", "LOCALHOST:3000"])("allows %s", (host) => {
    expect(checkHostAndOrigin(host, null, 3000)).toBeNull();
  });

  it.each([
    null,
    "evil.example:3000",
    "127.0.0.1:4000",
    "127.0.0.1",
    "0.0.0.0:3000",
    "192.168.1.5:3000",
  ])("rejects host %s (DNS rebinding)", (host) => {
    expect(checkHostAndOrigin(host, null, 3000)?.code).toBe("host");
  });

  it("uses FDE_SIM_PORT for the allowlist", () => {
    expect(checkHostAndOrigin("127.0.0.1:4100", null, 4100)).toBeNull();
    expect(checkHostAndOrigin("127.0.0.1:3000", null, 4100)?.code).toBe("host");
  });

  it("rejects a cross-site Origin and accepts a matching one", () => {
    expect(checkHostAndOrigin("127.0.0.1:3000", "http://127.0.0.1:3000", 3000)).toBeNull();
    expect(checkHostAndOrigin("127.0.0.1:3000", "https://evil.example", 3000)?.code).toBe("origin");
    expect(checkHostAndOrigin("127.0.0.1:3000", "http://localhost:3000", 3000)?.code).toBe(
      "origin"
    );
    expect(checkHostAndOrigin("127.0.0.1:3000", "null", 3000)?.code).toBe("origin");
  });
});

describe("checkLaunchToken", () => {
  const token = "a".repeat(64);

  it("needs the token in both cookie and header for /api routes", () => {
    expect(checkLaunchToken("/api/setup", token, token, token)).toBeNull();
    expect(checkLaunchToken("/api/setup", token, null, token)?.code).toBe("token");
    expect(checkLaunchToken("/api/setup", undefined, token, token)?.code).toBe("token");
    expect(checkLaunchToken("/api/setup", "b".repeat(64), "b".repeat(64), token)?.code).toBe(
      "token"
    );
  });

  it("exempts the bootstrap endpoint and pages", () => {
    expect(checkLaunchToken("/api/bootstrap", undefined, null, token)).toBeNull();
    expect(checkLaunchToken("/settings", undefined, null, token)).toBeNull();
  });

  it("keeps one token per process", () => {
    expect(getLaunchToken()).toBe(getLaunchToken());
    expect(getLaunchToken()).toMatch(/^[0-9a-f]{64}$/);
  });
});
