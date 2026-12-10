import "server-only";
import { AI_DIMENSIONS } from "@/lib/scenarios/schema";
import { demoForcedByEnv } from "@/lib/setup/demo-mode";
import { ProviderError } from "./errors";
import type { Adapter, ChatRequest, ChatResult } from "./types";

/**
 * Demo mode: canned replies for every role, so the UI can be tried without signing in or an API
 * key. Replies follow the real rules (the client reveals nothing, the coach only gives code for an
 * explained step, with a line left out), so the screens behave as they would for real. Docker
 * still runs the code.
 */
export const DEMO_MODEL = "demo";

const CLIENT_REPLIES = [
  "Good question. I'd rather not guess on that. What exactly do you need to know, and I'll tell you what I can?",
  "Honestly, the export is what it is. If something in it looks odd, ask me about that specific thing.",
  "I can't speak to the technical side, but I know how we use this day to day. What's the case you're thinking of?",
  "That's a fair thing to check. Nobody has looked at it closely before, which is partly why you're here.",
];

const lastUser = (request: ChatRequest) =>
  [...request.messages].reverse().find((m) => m.role === "user")?.content ?? "";

/**
 * The consultant's latest message. The coach gate sends the whole conversation as one block of
 * "Consultant: …" / "Coach: …" turns, so take the last consultant turn from it.
 */
function latestConsultantMessage(request: ChatRequest): string {
  const content = lastUser(request);
  const block = /<untrusted_conversation>\n([\s\S]*?)\n<\/untrusted_conversation>/.exec(
    content
  )?.[1];
  if (!block) return content;
  const turns = block.split(/\n\n(?=(?:Consultant|Coach): )/);
  const last = [...turns].reverse().find((t) => t.startsWith("Consultant: "));
  return last ? last.slice("Consultant: ".length) : "";
}

/** How to leave demo mode: the Settings switch can't when FDE_SIM_DEMO forces it. */
function turnOff(): string {
  return demoForcedByEnv()
    ? "Remove FDE_SIM_DEMO from your environment to turn demo mode off,"
    : "Turn demo mode off in Settings";
}

/** Long enough to read as an explanation of how they'd do the step, not a bare request. */
const EXPLAINED_CHARS = 140;

function stepFrom(text: string): number {
  const match = /\bstep\s*(\d+)/i.exec(text) ?? /\btodo\s*(\d+)/i.exec(text);
  return match ? Number(match[1]) : 1;
}

function coachReply(request: ChatRequest): string {
  const allowed = /they've explained step (\d+) well enough/.exec(request.system);
  if (allowed) {
    const step = allowed[1];
    // The tool's first parameter, so the snippet runs in the candidate's server.py.
    const param = /@mcp\.tool\(\)\s*\n\s*def\s+\w+\(\s*(\w+)/.exec(request.system)?.[1] ?? "rows";
    return [
      `Demo coach: here's the shape for step ${step}. Put it after the TODO ${step} comment, inside the function.`,
      "",
      "```python",
      "    cleaned = []",
      `    for row in ${param}:`,
      "        value = row[next(iter(row))].strip()",
      "        # your line: apply the rule you described to value",
      "        cleaned.append(value)",
      "```",
      "",
      "The sample tests won't pass yet: nothing is returned until the last step.",
      "",
      `Next piece: tell me how step ${Number(step) + 1} works, in your own words.`,
      "Check that row 1 comes out the way your rule says it should.",
    ].join("\n");
  }
  const onStep = /they're on step (\d+)/.exec(request.system);
  if (onStep) {
    return [
      `Demo coach: before I give you step ${onStep[1]}, tell me how you'd do it. What does it take in, what rule does it apply, and does it sit inside the loop or before it?`,
      "",
      `Next piece: explain step ${onStep[1]} in a couple of sentences.`,
      "Check that you can say what row 1 should look like after this step.",
    ].join("\n");
  }
  return [
    "Demo coach: ask me about a specific step (for example \"step 1\") and explain how you'd do it, and I'll give you that piece.",
    "",
    "Next piece: pick the step you're on.",
    "Check that you've read row 1 of the data file.",
  ].join("\n");
}

function json(request: ChatRequest): unknown {
  const name = request.jsonSchema?.name;
  switch (name) {
    case "client_gate":
      return { qualifiedFactIds: [] };
    case "client_reply":
      return {
        reply: CLIENT_REPLIES[request.messages.length % CLIENT_REPLIES.length],
        disclosedFactIds: [],
      };
    case "assistant_answer":
      return {
        code: "result = pd.Series({name: len(df) for name, df in dfs.items()}, name='rows')",
        explanation: "Demo assistant: counts the rows in each file, whatever you asked.",
        naiveCode: null,
        naiveExplanation: null,
        isCountQuestion: false,
      };
    case "coach_gate": {
      const message = latestConsultantMessage(request);
      const understood = message.length >= EXPLAINED_CHARS;
      return {
        step: stepFrom(message),
        understood,
        missing: understood ? "" : "how you'd do the step, in your own words",
      };
    }
    case "grader_claims":
      return { claims: [], injectionFacts: [] };
    case "grader_review":
      return {
        dimensions: Object.fromEntries(
          AI_DIMENSIONS.map((d) => [
            d,
            {
              score: 3,
              evidence: "Demo grade: no model read your session.",
              suggestion: `${turnOff()} for real feedback.`,
            },
          ])
        ),
        assistantRulings: [],
        injectionRulings: [],
        summary: `This is a demo grade. Every AI-scored dimension gets a 3; the hidden tests are real, because Docker ran them. ${turnOff()} and sign in for real feedback.`,
      };
    default:
      throw new ProviderError(
        "fake",
        "unknown",
        `Demo mode can't do this (${name ?? "free text"}). ${turnOff()} and sign in.`
      );
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createDemoAdapter(latencyMs = 700): Adapter {
  return {
    id: "fake",
    async chat(request): Promise<ChatResult> {
      await pause(latencyMs);
      if (request.role === "generator") {
        throw new ProviderError(
          "fake",
          "unknown",
          `Demo mode can't generate scenarios. ${turnOff()} and sign in.`
        );
      }
      const data = request.jsonSchema ? json(request) : null;
      const text =
        data !== null
          ? JSON.stringify(data)
          : request.role === "coach"
            ? coachReply(request)
            : "ready";
      return {
        text,
        json: data,
        provider: "fake",
        modelUsed: DEMO_MODEL,
        usage: null,
        latencyMs,
      };
    },
  };
}
