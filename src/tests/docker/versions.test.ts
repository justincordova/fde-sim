import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EXEC_VOLUME, RUNNER_IMAGE, RUNNER_VERSION } from "../../../shared/runner.ts";

const repo = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(repo, file), "utf8");

describe("runner version and volume names stay in sync", () => {
  it("compose tags the runner image with the expected version", () => {
    expect(read("compose.yaml")).toContain(`image: ${RUNNER_IMAGE}`);
  });

  it("the runner Dockerfile labels the expected version", () => {
    expect(read("docker/runner/Dockerfile")).toContain(
      `LABEL fde-sim.runner-version="${RUNNER_VERSION}"`
    );
  });

  it("compose gives the job volume its fixed name", () => {
    expect(read("compose.yaml")).toMatch(new RegExp(`exec-jobs:\\s+name: ${EXEC_VOLUME}`));
  });

  it("the app never gets the Docker socket", () => {
    const compose = read("compose.yaml");
    const appSection = compose.slice(compose.indexOf("\n  app:"), compose.indexOf("\nnetworks:"));
    expect(appSection).not.toContain("docker.sock");
  });
});
