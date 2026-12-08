import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { strictModeViolations, toStrictJsonSchema } from "@/lib/providers/json-schema";

describe("toStrictJsonSchema", () => {
  it("makes every property required and forbids extra properties, recursively", () => {
    const schema = toStrictJsonSchema(
      z.object({
        code: z.string(),
        naiveCode: z.string().nullable(),
        items: z.array(z.object({ id: z.string(), note: z.string().nullable() })),
      })
    );
    expect(strictModeViolations(schema)).toEqual([]);
    expect(schema).not.toHaveProperty("$schema");
    expect(schema.required).toEqual(["code", "naiveCode", "items"]);
  });

  it("detects violations", () => {
    expect(
      strictModeViolations({ type: "object", properties: { a: { type: "string" } }, required: [] })
    ).toEqual(["$.a is not required", "$ allows additional properties"]);
  });
});
