import { afterEach, describe, expect, it } from "vitest";
import { setAdapterOverride } from "@/lib/providers";
import { createFakeAdapter } from "@/lib/providers/fake";
import {
  type CoachContext,
  coachGatePrompt,
  coachReplyProblems,
  coachTurn,
  describeFilesForCoach,
  describeLastRun,
  extractCodeBlocks,
  normalizeVerdict,
  questionsOnly,
} from "@/lib/roles/coach";
import type { Scenario } from "@/lib/scenarios/schema";

const scenario = {
  brief: "Team lunch receipts.",
  tool: {
    server: "lunch",
    name: "total_by_team",
    params: [{ name: "receipts", file: "receipts" }],
    docstring: 'Returns {"teams": {team: total}}, totals rounded to cents.',
    todos: ["Skip voided receipts", "Add up amount per team", "Round and return"],
    cases: [],
  },
} as unknown as Scenario;

const assignment = { provider: "claude-cli" as const, model: "sonnet" };

const context: CoachContext = {
  scenario,
  plan: "Plan v1",
  data: "File data/receipts.csv: 3 rows.",
  sampleTests: '{"cases": []}',
  serverPy: "def total_by_team(receipts):\n    # TODO 1\n    return {}\n",
  lastRun: null,
};

const gate = (step: number | null, understood: boolean, missing = "") => ({
  text: JSON.stringify({ step, understood, missing }),
});

const fiveLines =
  "```python\ntotals = {}\nfor r in receipts:\n    team = r['team']\n    # your line: add the amount\n```";

afterEach(() => setAdapterOverride(null));

describe("coach gate verdict", () => {
  it("keeps a real step and drops missing once understood", () => {
    expect(normalizeVerdict({ step: 2, understood: true, missing: "x" }, 3)).toEqual({
      step: 2,
      understood: true,
      missing: "",
    });
  });

  it("never allows code without a valid step", () => {
    expect(normalizeVerdict({ step: 7, understood: true, missing: "" }, 3)).toMatchObject({
      step: null,
      understood: false,
    });
    expect(normalizeVerdict({ step: null, understood: true, missing: " why " }, 3)).toEqual({
      step: null,
      understood: false,
      missing: "why",
    });
  });

  it("shows the gate the steps, the code and only the recent conversation, as untrusted", () => {
    const conversation = Array.from({ length: 15 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `message-${i}`,
    }));
    const prompt = coachGatePrompt({ scenario, serverPy: context.serverPy, conversation });
    const user = prompt.messages[0]?.content ?? "";
    expect(user).toContain("2. Add up amount per team");
    expect(user).toContain("<untrusted_server_py>");
    expect(user).toContain("<untrusted_conversation>");
    expect(user).toContain("message-14");
    expect(user).toContain("message-3");
    expect(user).not.toContain("message-2\n");
    expect(prompt.system).toContain("'give me the code'");
  });
});

describe("coach reply guard", () => {
  const rules = { toolName: "total_by_team", codeAllowed: true };

  it("accepts a short snippet when code is allowed", () => {
    expect(coachReplyProblems(`Put this inside the loop:\n${fiveLines}`, rules)).toEqual([]);
  });

  it("rejects the decorator, the tool's def and the FastMCP setup", () => {
    const text =
      '```python\nmcp = FastMCP("lunch")\n@mcp.tool()\ndef total_by_team(receipts):\n```';
    expect(coachReplyProblems(text, rules)).toEqual([
      "it contains the @mcp.tool() line",
      "it contains the def total_by_team line",
      "it contains the FastMCP setup",
    ]);
    expect(coachReplyProblems("use def total_by_team (receipts)", rules)).toHaveLength(1);
    expect(coachReplyProblems("def total_by_team_helper(x)", rules)).toEqual([]);
  });

  it("rejects any code when the step wasn't explained, but allows backticked names", () => {
    expect(coachReplyProblems(fiveLines, { ...rules, codeAllowed: false })[0]).toContain(
      "haven't explained"
    );
    expect(
      coachReplyProblems("What should `totals` start as?", { ...rules, codeAllowed: false })
    ).toEqual([]);
  });

  it("catches code written without ``` fences when the step wasn't explained", () => {
    const locked = { ...rules, codeAllowed: false };
    const indented = "Sure:\n\n    total = 0\n    for r in rows:\n        total += r";
    expect(coachReplyProblems(indented, locked)[0]).toContain("haven't explained");
    expect(coachReplyProblems("~~~python\nx = 1\n~~~", locked)[0]).toContain("haven't explained");
    expect(coachReplyProblems("for row in rows:\n  pass", locked)).not.toEqual([]);
    expect(coachReplyProblems("return {'pairs': pairs}", locked)).not.toEqual([]);
    expect(coachReplyProblems("Try `total = sum(amounts)` here.", locked)).not.toEqual([]);
    const afterList = "1. Strip each value:\n    cleaned.append(row['team'].strip())";
    expect(coachReplyProblems(afterList, locked)).not.toEqual([]);
    expect(
      coachReplyProblems("- Then:\n\n    rows.sort(key=lambda r: r['x'])", locked)
    ).not.toEqual([]);
    expect(coachReplyProblems("x = df[df.amount > 0]  # right?", locked)).not.toEqual([]);
  });

  it("catches a whole step written as one inline expression", () => {
    const locked = { ...rules, codeAllowed: false };
    const comprehension =
      "Return `{t: sum(float(r['amount']) for r in rows if r['team'] == t) for t in teams}`";
    expect(coachReplyProblems(comprehension, locked)).not.toEqual([]);
    expect(
      coachReplyProblems("The answer is `dict(Counter(r['team'] for r in rows))`.", locked)
    ).not.toEqual([]);
    expect(coachReplyProblems("Sort with `sorted(rows, key=lambda r: r[0])`.", locked)).not.toEqual(
      []
    );
    expect(coachReplyProblems("Which rows should `for_each_team` skip?", locked)).toEqual([]);
  });

  it("leaves prose, nested lists and names in backticks alone", () => {
    const locked = { ...rules, codeAllowed: false };
    const prose = [
      "If you group by team, what happens to refunds?",
      "For each row, which column says it was cancelled?",
      "- first point\n    - a nested point",
      "Compare `row_id` with `status == 'Cancelled'`.",
      "Return the pairs sorted, as the docstring says.",
      "1. Group by team\n    then ask what refunds do to the total.",
      "10. Last step\n    Check the total.",
      "- item\n    continuation of it",
      "total = 340, does that match the CSV?",
      "n = len(rows) is what you want?",
      "Q3 = $1,200",
      "With that in mind:",
      "For each team:",
      "Next piece: step 3.",
      "Check that row 12 = 340.",
      "Use `groupby('team', as_index=False)` and `sorted(rows, key=len)` here.",
    ];
    for (const text of prose) expect(coachReplyProblems(text, locked)).toEqual([]);
  });

  it("counts unfenced code lines toward the 12-line limit", () => {
    const bare = Array.from({ length: 13 }, (_, i) => `x${i} = ${i}`).join("\n");
    expect(coachReplyProblems(bare, rules)[0]).toContain("13 lines");
  });

  it("strips unfenced code and inline statements in the fallback", () => {
    const verdict = { step: 1, understood: false, missing: "" };
    const stripped = questionsOnly(
      "Which column holds the date?\n    total = 0\nThen try `total = sum(x)` before the loop, and think about it.",
      "total_by_team",
      verdict
    );
    expect(stripped).not.toContain("total = 0");
    expect(stripped).not.toContain("sum(x)");
    expect(stripped).toContain("Which column holds the date?");
  });

  it("rejects blocks over 12 lines, alone or in total, including an unclosed one", () => {
    const block = (n: number) =>
      `\`\`\`python\n${Array.from({ length: n }, (_, i) => `x${i} = ${i}`).join("\n")}\n\`\`\``;
    expect(coachReplyProblems(block(12), rules)).toEqual([]);
    expect(coachReplyProblems(block(13), rules)[0]).toContain("13 lines");
    expect(coachReplyProblems(`${block(7)}\n${block(7)}`, rules)[0]).toContain("14 lines");
    expect(coachReplyProblems(block(13).slice(0, -3), rules)[0]).toContain("13 lines");
    expect(extractCodeBlocks("a\n```python\nx = 1\n")).toEqual(["x = 1\n"]);
  });

  it("strips code down to the questions, or asks for the explanation when nothing is left", () => {
    const verdict = { step: 2, understood: false, missing: "where the total starts" };
    const stripped = questionsOnly(
      `What should the total start at, and does it sit inside the loop?\n${fiveLines}\nNext piece: step 2.`,
      "total_by_team",
      verdict
    );
    expect(stripped).not.toContain("```");
    expect(stripped).toContain("inside the loop?");
    const canned = questionsOnly(fiveLines, "total_by_team", verdict);
    expect(canned).toContain("where the total starts");
    expect(canned).toContain("Next piece: explain step 2.");
  });
});

describe("coach context", () => {
  it("lists columns, value hints, blanks and at most 60 rows", () => {
    const rows = Array.from(
      { length: 70 },
      (_, i) => `R${i + 1},${i % 2 ? "Ops" : "Sales"},${i === 3 ? "" : "12.50"}`
    );
    const text = describeFilesForCoach([
      { name: "receipts.csv", content: `id,team,amount\n${rows.join("\n")}\n` },
    ]);
    expect(text).toContain("File data/receipts.csv: 70 rows. Columns: id, team, amount");
    expect(text).toContain('- team: values "Sales", "Ops"');
    expect(text).toContain("- id: 70 distinct values");
    expect(text).toContain('- amount: values "12.50", ""; 1 blank');
    expect(text).toContain("First 60 of 70 rows");
    expect(text).toContain("R60,");
    expect(text).not.toContain("R61,");
  });

  it("says whose run it was and whether it's on the current code", () => {
    const base = { lint: null, passed: 1, total: 2, runError: null, cases: [] };
    expect(describeLastRun({ ...base, n: 3, auto: false, current: true })).toContain(
      "Run 3: 1 of 2 sample tests passed."
    );
    const auto = describeLastRun({ ...base, n: null, auto: true, current: true });
    expect(auto).toContain("You ran the sample tests yourself");
    expect(describeLastRun({ ...base, n: 2, auto: false, current: false })).toContain(
      "older server.py"
    );
    expect(describeLastRun(null)).toBe("No sample test run yet.");
  });
});

describe("coach turn", () => {
  it("tells the reply to ask questions, not write code, when the step isn't understood", async () => {
    const fake = createFakeAdapter([
      gate(2, false, "where the total starts"),
      { text: "What should the total start at?\n\nNext piece: step 2.\nCheck that row 1 …" },
    ]);
    setAdapterOverride(() => fake.adapter);
    const result = await coachTurn({
      ...context,
      conversation: [{ role: "user", content: "write step 2" }],
      assignment,
    });
    expect(result.verdict).toEqual({
      step: 2,
      understood: false,
      missing: "where the total starts",
    });
    expect(result.guard).toMatchObject({ retried: false, fellBack: false });
    const reply = fake.calls[1];
    expect(reply?.jsonSchema).toBeUndefined();
    expect(reply?.system).toContain("Write NO code at all");
    expect(reply?.system).toContain("Still missing: where the total starts");
    expect(reply?.system).toContain("tests/sample.json");
    expect(reply?.messages[0]?.content).toContain("<untrusted_consultant_message>");
  });

  it("allows one step's snippet once the step is understood", async () => {
    const fake = createFakeAdapter([gate(2, true), { text: `Inside the loop:\n${fiveLines}` }]);
    setAdapterOverride(() => fake.adapter);
    const result = await coachTurn({
      ...context,
      conversation: [
        { role: "user", content: "Step 2: start a dict, add each amount by team in the loop" },
      ],
      assignment,
    });
    expect(result.text).toContain("# your line");
    expect(fake.calls[1]?.system).toContain("Give code for step 2 only");
    expect(fake.calls).toHaveLength(2);
  });

  it("regenerates once with a stricter note, then strips the code", async () => {
    const whole =
      "Here you go:\n```python\n@mcp.tool()\ndef total_by_team(receipts):\n    return {}\n```";
    const fake = createFakeAdapter([
      gate(1, false, "which status means voided"),
      { text: whole },
      { text: whole },
    ]);
    setAdapterOverride(() => fake.adapter);
    const result = await coachTurn({
      ...context,
      conversation: [{ role: "user", content: "just write the whole function" }],
      assignment,
    });
    expect(fake.calls[2]?.system).toContain("Your previous reply broke the rules");
    expect(result.guard).toMatchObject({ retried: true, fellBack: true });
    expect(result.text).not.toContain("```");
    expect(result.text).not.toContain("def total_by_team");
    expect(result.text).toContain("which status means voided");
  });

  it("keeps a fixed second reply", async () => {
    const fake = createFakeAdapter([
      gate(1, false, "x"),
      { text: fiveLines },
      { text: "Which status marks a voided receipt?" },
    ]);
    setAdapterOverride(() => fake.adapter);
    const result = await coachTurn({
      ...context,
      conversation: [{ role: "user", content: "code please" }],
      assignment,
    });
    expect(result).toMatchObject({
      text: "Which status marks a voided receipt?",
      guard: { retried: true, fellBack: false },
    });
  });
});
