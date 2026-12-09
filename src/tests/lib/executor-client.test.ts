import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createExecutorClient, ExecutorError } from "@/lib/executor/client";

let dir: string;
let secretFile: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "fde-secret-"));
  secretFile = path.join(dir, "executor-secret");
  await writeFile(secretFile, "old-secret\n");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("executor client", () => {
  it("re-reads the secret and retries once after a 401", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (_url: URL, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).authorization as string;
      seen.push(auth);
      if (auth === "Bearer old-secret") {
        await writeFile(secretFile, "new-secret\n");
        return jsonResponse(401, { error: "bad", code: "unauthorized" });
      }
      return jsonResponse(200, { killed: 0 });
    }) as unknown as typeof fetch;
    const client = createExecutorClient({ url: "http://executor:3100", secretFile, fetchImpl });
    await expect(client.kill("s1", "tests")).resolves.toEqual({ killed: 0 });
    expect(seen).toEqual(["Bearer old-secret", "Bearer new-secret"]);
  });

  it("classifies scenario and infra errors", async () => {
    const fetchImpl = (async () =>
      jsonResponse(422, { error: "symlink", code: "scenario" })) as unknown as typeof fetch;
    const client = createExecutorClient({ url: "http://executor:3100", secretFile, fetchImpl });
    const error = await client.status().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExecutorError);
    expect((error as ExecutorError).isInfra).toBe(false);

    const down = createExecutorClient({
      url: "http://executor:3100",
      secretFile,
      fetchImpl: (async () => {
        throw new Error("ECONNREFUSED");
      }) as unknown as typeof fetch,
    });
    const infra = await down.status().catch((e: unknown) => e);
    expect((infra as ExecutorError).isInfra).toBe(true);
  });
});
