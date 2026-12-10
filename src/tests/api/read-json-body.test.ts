import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { MAX_JSON_BODY_BYTES, readJsonBody } from "@/lib/api/route";

const schema = z.object({ text: z.string() });

/** A streamed body with no Content-Length, like a chunked request. */
function streamed(bytes: number) {
  const chunk = new TextEncoder().encode("a".repeat(64 * 1024));
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= bytes) return controller.close();
      controller.enqueue(chunk);
      sent += chunk.byteLength;
    },
  });
  return new NextRequest("http://127.0.0.1:3000/api/x", {
    method: "POST",
    body,
    duplex: "half",
  });
}

describe("readJsonBody", () => {
  it("parses a body within the cap", async () => {
    const request = new NextRequest("http://127.0.0.1:3000/api/x", {
      method: "POST",
      body: JSON.stringify({ text: "hi" }),
    });
    await expect(readJsonBody(request, schema)).resolves.toEqual({ text: "hi" });
  });

  it("refuses a streamed body over 1 MB without reading all of it", async () => {
    await expect(readJsonBody(streamed(MAX_JSON_BODY_BYTES * 4), schema)).rejects.toMatchObject({
      statusCode: 413,
    });
  });
});
