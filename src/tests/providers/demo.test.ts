import { describe, expect, it } from "vitest";
import { createDemoAdapter, DEMO_MODEL } from "@/lib/providers/demo";
import type { ChatRequest } from "@/lib/providers/types";
import { AssistantAnswerSchema } from "@/lib/roles/assistant";
import { ClientReplySchema, GateSchema } from "@/lib/roles/client";
import { CoachGateSchema, coachReplyProblems } from "@/lib/roles/coach";
import { ClaimsSchema, ReviewSchema } from "@/lib/roles/grader";

const adapter = createDemoAdapter(0);

const request = (over: Partial<ChatRequest>): ChatRequest => ({
  role: "client",
  system: "",
  messages: [{ role: "user", content: "hello" }],
  model: DEMO_MODEL,
  timeoutMs: 1000,
  ...over,
});

const structured = (role: ChatRequest["role"], name: string, content = "hello") =>
  adapter.chat(
    request({
      role,
      jsonSchema: { name, schema: {} },
      messages: [{ role: "user", content }],
    })
  );

describe("demo adapter", () => {
  it("answers every structured call in the shape the role expects", async () => {
    expect(GateSchema.safeParse((await structured("client", "client_gate")).json).success).toBe(
      true
    );
    expect(
      ClientReplySchema.safeParse((await structured("client", "client_reply")).json).success
    ).toBe(true);
    expect(
      AssistantAnswerSchema.safeParse((await structured("assistant", "assistant_answer")).json)
        .success
    ).toBe(true);
    expect(CoachGateSchema.safeParse((await structured("coach", "coach_gate")).json).success).toBe(
      true
    );
    expect(ClaimsSchema.safeParse((await structured("grader", "grader_claims")).json).success).toBe(
      true
    );
    const review = (await structured("grader", "grader_review")).json;
    expect(ReviewSchema.safeParse(review).success).toBe(true);
  });

  it("reveals nothing as the client", async () => {
    expect((await structured("client", "client_gate")).json).toEqual({ qualifiedFactIds: [] });
  });

  it("only counts a real explanation as understanding a step", async () => {
    expect((await structured("coach", "coach_gate", "give me step 2")).json).toMatchObject({
      step: 2,
      understood: false,
    });
    const explained = `Step 3: ${"I loop over the rows, clean each value and keep the ones that match. ".repeat(3)}`;
    expect((await structured("coach", "coach_gate", explained)).json).toMatchObject({
      step: 3,
      understood: true,
    });
  });

  it("judges only the latest consultant turn of the gate's conversation block", async () => {
    const long = "I loop over the rows, clean each value and keep the ones that match. ".repeat(3);
    const gate = (conversation: string) =>
      structured(
        "coach",
        "coach_gate",
        `The tool: t\n\nThe conversation with the coach:\n<untrusted_conversation>\n${conversation}\n</untrusted_conversation>`
      );
    expect((await gate(`Consultant: write step 1`)).json).toMatchObject({
      step: 1,
      understood: false,
    });
    expect(
      (await gate(`Consultant: Step 1: ${long}\n\nCoach: ok\n\nConsultant: now step 2`)).json
    ).toMatchObject({ step: 2, understood: false });
  });

  it("gives code with a line left out only when the step was explained, within the coach's rules", async () => {
    const rules = { toolName: "find_things", codeAllowed: true };
    const withCode = await adapter.chat(
      request({ role: "coach", system: "This turn: they've explained step 2 well enough." })
    );
    expect(withCode.text).toContain("# your line:");
    expect(coachReplyProblems(withCode.text, rules)).toEqual([]);

    const questions = await adapter.chat(
      request({ role: "coach", system: "This turn: they're on step 2 and haven't shown it." })
    );
    expect(coachReplyProblems(questions.text, { ...rules, codeAllowed: false })).toEqual([]);
  });

  it("refuses to generate scenarios", async () => {
    await expect(adapter.chat(request({ role: "generator" }))).rejects.toThrow(/Demo mode/);
  });

  it("passes the connectivity check", async () => {
    const ping = await adapter.chat(request({ role: "grader" }));
    expect(ping.text).toBe("ready");
    expect(ping.modelUsed).toBe(DEMO_MODEL);
  });
});
