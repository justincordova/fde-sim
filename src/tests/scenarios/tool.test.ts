import { describe, expect, it } from "vitest";
import { rowsKey, type Tool, ToolSchema, toolProblems } from "@/lib/scenarios/schema";
import { buildSampleTests, pickRows, renderServerPy, toPublicTool } from "@/lib/scenarios/tool";

const tool: Tool = {
  server: "duplicate-checker",
  name: "find_duplicate_payments",
  params: [
    { name: "payments", file: "payments" },
    { name: "vendors", file: "vendors" },
  ],
  docstring: 'Find duplicates.\n\nReturns {"groups": [[payment_id, ...], ...]}, sorted.',
  todos: ["Clean the invoice numbers", "Drop payments that don't count", "Group and sort"],
  cases: [
    { name: "sample_a", sample: true, rows: { payments: ["P1", "P2"], vendors: "all" } },
    { name: "sample_b", sample: true, rows: { payments: ["P3"], vendors: "all" } },
    { name: "hidden_all", rows: { payments: "all", vendors: "all" } },
    { name: "hidden_b", rows: { payments: ["P2", "P3"], vendors: "all" } },
    { name: "hidden_c", rows: { payments: ["P1"], vendors: ["V1"] } },
    { name: "hidden_d", rows: { payments: ["P4"], vendors: "all" } },
  ],
};
const files = ["payments", "vendors"];

describe("renderServerPy", () => {
  it("builds a FastMCP skeleton with the docstring, numbered TODOs and a placeholder return", () => {
    expect(renderServerPy(tool)).toBe(
      [
        "from mcp.server.fastmcp import FastMCP",
        "",
        'mcp = FastMCP("duplicate-checker")',
        "",
        "",
        "@mcp.tool()",
        "def find_duplicate_payments(payments: list[dict], vendors: list[dict]) -> dict:",
        '    """Find duplicates.',
        "",
        '    Returns {"groups": [[payment_id, ...], ...]}, sorted.',
        '    """',
        "    # TODO 1: Clean the invoice numbers",
        "    # TODO 2: Drop payments that don't count",
        "    # TODO 3: Group and sort",
        "    return {}",
        "",
        "",
        'if __name__ == "__main__":',
        "    mcp.run()",
        "",
      ].join("\n")
    );
  });

  it("keeps a one-line docstring on one line", () => {
    expect(renderServerPy({ ...tool, docstring: "Find duplicates." })).toContain(
      '    """Find duplicates."""\n'
    );
  });
});

describe("toolProblems", () => {
  it("accepts a well-formed tool", () => {
    expect(ToolSchema.parse(tool)).toEqual(tool);
    expect(toolProblems(tool, files)).toEqual([]);
  });

  it("needs 2 samples and 4 hidden cases", () => {
    const few = { ...tool, cases: tool.cases.slice(1, 4) };
    expect(toolProblems(few, files)).toEqual([
      "needs at least 2 sample cases, has 1",
      "needs at least 4 hidden cases, has 2",
    ]);
  });

  it("rejects a hidden case identical to a sample, whatever the id order", () => {
    const copy = { name: "hidden_copy", rows: { vendors: "all" as const, payments: ["P2", "P1"] } };
    expect(toolProblems({ ...tool, cases: [...tool.cases, copy] }, files)).toEqual([
      "hidden case hidden_copy is identical to sample case sample_a",
    ]);
  });

  it("checks params against files and cases against params", () => {
    const broken: Tool = {
      ...tool,
      params: [...tool.params, { name: "extra", file: "missing" }],
      cases: tool.cases.map((c, i) =>
        i === 0 ? { ...c, rows: { payments: ["P1"], bogus: "all" as const } } : c
      ),
    };
    expect(toolProblems(broken, files)).toEqual(
      expect.arrayContaining([
        "param extra reads missing, which isn't in files",
        "case sample_a has no rows for vendors, extra",
        "case sample_a has rows for unknown params bogus",
      ])
    );
  });

  it("rejects TODOs that span lines and Python keywords as names", () => {
    expect(ToolSchema.safeParse({ ...tool, todos: ["a\nb", "c", "d"] }).success).toBe(false);
    expect(ToolSchema.safeParse({ ...tool, name: "class" }).success).toBe(false);
    expect(ToolSchema.safeParse({ ...tool, docstring: 'say """hi"""' }).success).toBe(false);
  });

  it("canonicalizes row selections", () => {
    expect(rowsKey({ a: ["2", "1", "1"], b: "all" })).toBe(rowsKey({ b: "all", a: ["1", "2"] }));
  });
});

const payments = 'payment_id,amount\nP1,"1,000.00"\nP2,5\nP1,7\n';
const vendors = "vendor_id,name\nV1,Acme\nV2,Beta\n";

describe("pickRows", () => {
  it("returns dicts of strings picked by the first column, in file order", () => {
    expect(pickRows(payments, ["P1"])).toEqual([
      { payment_id: "P1", amount: "1,000.00" },
      { payment_id: "P1", amount: "7" },
    ]);
    expect(pickRows(vendors, "all")).toHaveLength(2);
  });
});

describe("buildSampleTests", () => {
  it("includes only sample cases, with their inputs and expected results", () => {
    const file = buildSampleTests(
      toPublicTool(tool),
      [
        {
          name: "sample_a",
          sample: true,
          rows: { payments: ["P2"], vendors: ["V2"] },
          expected: { groups: [] },
        },
        {
          name: "hidden_all",
          sample: false,
          rows: { payments: "all", vendors: "all" },
          expected: { groups: [["P1"]] },
        },
      ],
      [
        { name: "payments.csv", content: payments },
        { name: "vendors.csv", content: vendors },
      ]
    );
    expect(file.tool).toBe("find_duplicate_payments");
    expect(file.tests).toEqual([
      {
        name: "sample_a",
        input: {
          payments: [{ payment_id: "P2", amount: "5" }],
          vendors: [{ vendor_id: "V2", name: "Beta" }],
        },
        expected: { groups: [] },
      },
    ]);
    expect(JSON.stringify(file)).not.toContain("hidden_all");
  });

  it("leaves the cases out of the public tool", () => {
    expect(JSON.stringify(toPublicTool(tool))).not.toContain("hidden_");
  });
});
