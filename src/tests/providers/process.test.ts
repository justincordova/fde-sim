import os from "node:os";
import { describe, expect, it } from "vitest";
import { runProcess } from "@/lib/providers/process";

const options = (timeoutMs: number) => ({
  cwd: os.tmpdir(),
  env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
  stdin: "",
  timeoutMs,
});

describe("runProcess", () => {
  it("kills the whole process group on timeout, including grandchildren holding stdout", async () => {
    // Like npm-installed CLIs: a wrapper whose child inherits stdout and keeps running.
    const started = Date.now();
    const result = await runProcess("sh", ["-c", "sleep 30 & sleep 30"], options(300));
    expect(result.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("returns output and the exit code normally", async () => {
    const result = await runProcess("sh", ["-c", "echo hi; exit 3"], options(5_000));
    expect(result).toMatchObject({ exitCode: 3, stdout: "hi\n", timedOut: false });
  });
});
