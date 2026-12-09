import { describe, expect, it } from "vitest";
import { strictModeViolations, toStrictJsonSchema } from "@/lib/providers/json-schema";
import { AssistantAnswerSchema } from "@/lib/roles/assistant";
import { ClientReplySchema, GateSchema } from "@/lib/roles/client";
import { CoachGateSchema } from "@/lib/roles/coach";
import { GeneratedScenarioSchema } from "@/lib/roles/generator";
import { ClaimsSchema, ReviewSchema } from "@/lib/roles/grader";

describe("structured-output schemas", () => {
  it.each([
    ["client_gate", GateSchema],
    ["client_reply", ClientReplySchema],
    ["coach_gate", CoachGateSchema],
    ["assistant_answer", AssistantAnswerSchema],
    ["grader_claims", ClaimsSchema],
    ["grader_review", ReviewSchema],
    ["generated_scenario", GeneratedScenarioSchema],
  ])("%s meets strict-mode rules", (_name, schema) => {
    expect(strictModeViolations(toStrictJsonSchema(schema))).toEqual([]);
  });
});
