import { describe, expect, it } from "vitest";
import { isDockerStartFailure } from "../../../executor/src/jobs.ts";

describe("isDockerStartFailure", () => {
  it("treats exit 125 as a Docker failure only when Docker itself reported it", () => {
    expect(isDockerStartFailure(125, "docker: Error response from daemon: no such image\n")).toBe(
      true
    );
    expect(isDockerStartFailure(125, "")).toBe(false);
    expect(isDockerStartFailure(125, "Traceback...\nSystemExit: 125\n")).toBe(false);
    expect(isDockerStartFailure(1, "docker: something\n")).toBe(false);
  });
});
