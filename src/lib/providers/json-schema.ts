import "server-only";
import { z } from "zod/v4";

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strictify(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strictify);
  if (!isObject(node)) return node;
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "$schema") continue;
    out[key] = strictify(value);
  }
  if (out.type === "object" && isObject(out.properties)) {
    out.required = Object.keys(out.properties);
    out.additionalProperties = false;
  }
  return out;
}

/**
 * Converts a Zod schema to a JSON schema that meets both providers' strict-mode rules:
 * every property required (optional fields must be nullable instead) and no additional properties.
 */
export function toStrictJsonSchema(schema: z.ZodType): JsonObject {
  return strictify(
    z.toJSONSchema(schema, { io: "output", unrepresentable: "throw" })
  ) as JsonObject;
}

/** Lists every strict-mode violation in a JSON schema. Empty when the schema is fine. */
export function strictModeViolations(schema: unknown, at = "$"): string[] {
  if (Array.isArray(schema))
    return schema.flatMap((s, i) => strictModeViolations(s, `${at}[${i}]`));
  if (!isObject(schema)) return [];
  const problems: string[] = [];
  if (schema.type === "object") {
    const props = isObject(schema.properties) ? Object.keys(schema.properties) : [];
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const p of props) if (!required.includes(p)) problems.push(`${at}.${p} is not required`);
    if (schema.additionalProperties !== false) problems.push(`${at} allows additional properties`);
  }
  for (const [key, value] of Object.entries(schema)) {
    if (isObject(value) || Array.isArray(value)) {
      problems.push(...strictModeViolations(value, `${at}.${key}`));
    }
  }
  return problems;
}
