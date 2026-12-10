import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXEC_VOLUME,
  minDockerEngineMajor,
  RUNNER_IMAGE,
  RUNNER_VERSION,
} from "../../../shared/runner.ts";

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

describe("minDockerEngineMajor", () => {
  it("needs 28 on native Linux, where older engines expose 127.0.0.1 ports to the LAN", () => {
    expect(minDockerEngineMajor("Ubuntu 24.04.1 LTS")).toBe(28);
    expect(minDockerEngineMajor("Debian GNU/Linux 12 (bookworm)")).toBe(28);
  });

  it("allows 26 on Docker Desktop and OrbStack, which run the engine in a VM", () => {
    expect(minDockerEngineMajor("Docker Desktop")).toBe(26);
    expect(minDockerEngineMajor("OrbStack")).toBe(26);
    expect(minDockerEngineMajor("Ubuntu 24.04 LTS", "colima")).toBe(26);
    expect(minDockerEngineMajor("Alpine Linux v3.20", "lima-rancher-desktop")).toBe(26);
    expect(minDockerEngineMajor("Ubuntu 24.04 LTS", "build-server")).toBe(28);
  });
});
