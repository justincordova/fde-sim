import { describe, expect, it } from "vitest";
import { parseKillRequest, parseRunRequest, RequestError } from "../../../executor/src/validate.ts";

const base = {
  type: "tests",
  sessionId: "s1",
  scenarioId: "dup-invoices",
  code: "print(1)",
  suite: "sample",
};

describe("parseRunRequest", () => {
  it("accepts a valid request and fills the default timeout", () => {
    expect(parseRunRequest(base)).toMatchObject({
      type: "tests",
      timeoutMs: 30_000,
      code: "print(1)",
      suite: "sample",
    });
  });

  it("requires a suite for tests runs and forbids it otherwise", () => {
    expect(() => parseRunRequest({ ...base, suite: undefined })).toThrow(/suite must be/);
    expect(() => parseRunRequest({ ...base, suite: "all" })).toThrow(/suite must be/);
    expect(() =>
      parseRunRequest({
        type: "lint",
        sessionId: "s1",
        scenarioId: "x",
        code: "1",
        suite: "sample",
      })
    ).toThrow(/only allowed for tests/);
    expect(parseRunRequest({ type: "reference", sessionId: "s1", scenarioId: "x" })).toMatchObject({
      type: "reference",
      timeoutMs: 60_000,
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

  it("requires code for assistant, tests and lint runs and forbids it otherwise", () => {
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
    expect(parseKillRequest({ sessionId: "s1", type: "tests" })).toEqual({
      sessionId: "s1",
      type: "tests",
    });
    expect(() => parseKillRequest({ sessionId: "s1", type: "tests", name: "x" })).toThrow(
      RequestError
    );
  });
});
