import { describe, expect, it } from "vitest";
import { parseKillRequest, parseRunRequest, RequestError } from "../../../executor/src/validate.ts";

const base = { type: "part2", sessionId: "s1", scenarioId: "dup-invoices", code: "print(1)" };

describe("parseRunRequest", () => {
  it("accepts a valid request and fills the default timeout", () => {
    expect(parseRunRequest(base)).toMatchObject({
      type: "part2",
      timeoutMs: 30_000,
      code: "print(1)",
    });
  });

  it.each(["image", "flags", "command", "path", "mounts", "env"])("rejects a %s field", (key) => {
    expect(() => parseRunRequest({ ...base, [key]: "x" })).toThrow(RequestError);
  });

  it("rejects unknown run types", () => {
    expect(() => parseRunRequest({ ...base, type: "shell" })).toThrow(/type must be/);
  });

  it.each(["../etc", "Upper", "a/b", "", "-lead"])("rejects scenario id %j", (scenarioId) => {
    expect(() => parseRunRequest({ ...base, scenarioId })).toThrow(/scenarioId/);
  });

  it("enforces timeout bounds", () => {
    expect(() => parseRunRequest({ ...base, timeoutMs: 999_999 })).toThrow(/timeoutMs/);
    expect(() => parseRunRequest({ ...base, timeoutMs: 1.5 })).toThrow(/timeoutMs/);
  });

  it("requires code for assistant and part2 runs and forbids it otherwise", () => {
    expect(() => parseRunRequest({ ...base, code: undefined })).toThrow(/code is required/);
    expect(() =>
      parseRunRequest({ type: "generate", sessionId: "s1", scenarioId: "x", code: "1" })
    ).toThrow(/not allowed/);
  });

  it("only allows naiveFactId on solution runs", () => {
    expect(() => parseRunRequest({ ...base, naiveFactId: "trim" })).toThrow(/only allowed/);
    expect(
      parseRunRequest({
        type: "solution",
        sessionId: "s1",
        scenarioId: "x",
        naiveFactId: "trim_names",
      })
    ).toMatchObject({ naiveFactId: "trim_names" });
  });

  it("rejects oversized code", () => {
    expect(() => parseRunRequest({ ...base, code: "x".repeat(200_001) })).toThrow(/too large/);
  });
});

describe("parseKillRequest", () => {
  it("accepts session and type only", () => {
    expect(parseKillRequest({ sessionId: "s1", type: "part2" })).toEqual({
      sessionId: "s1",
      type: "part2",
    });
    expect(() => parseKillRequest({ sessionId: "s1", type: "part2", name: "x" })).toThrow(
      RequestError
    );
  });
});
