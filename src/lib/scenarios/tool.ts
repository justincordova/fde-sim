// The Part 2 workspace built from a scenario's `tool`: the server.py skeleton the candidate
// starts from, and tests/sample.json. Pure, so both are unit-tested.

import { parseCsv } from "@/lib/csv";
import type { JsonValue, RowPick, Tool, ToolTest } from "./schema";

/** What the browser may see of the tool. Cases (and so the hidden tests' inputs) stay server-side. */
export type PublicTool = Pick<Tool, "server" | "name" | "params" | "docstring" | "todos">;

export function toPublicTool(tool: Tool): PublicTool {
  return {
    server: tool.server,
    name: tool.name,
    params: tool.params,
    docstring: tool.docstring,
    todos: tool.todos,
  };
}

export const SERVER_PY = "server.py";
export const SAMPLE_TESTS_PATH = "tests/sample.json";

function docstringBlock(docstring: string): string {
  const lines = docstring.trim().split("\n");
  if (lines.length === 1) return `    """${lines[0]}"""`;
  const body = lines.map((line, i) =>
    i === 0 || line.trim() === "" ? line.trimEnd() : `    ${line}`
  );
  return `    """${body.join("\n")}\n    """`;
}

/**
 * The server.py the candidate starts from: a FastMCP server with one tool stub, its docstring,
 * the TODOs as numbered comments and a placeholder return. The runner imports it as a module,
 * so the `mcp.run()` block only runs when the candidate starts the server themselves.
 */
export function renderServerPy(tool: PublicTool): string {
  const signature = tool.params.map((p) => `${p.name}: list[dict]`).join(", ");
  return [
    "from mcp.server.fastmcp import FastMCP",
    "",
    `mcp = FastMCP(${JSON.stringify(tool.server)})`,
    "",
    "",
    "@mcp.tool()",
    `def ${tool.name}(${signature}) -> dict:`,
    docstringBlock(tool.docstring),
    ...tool.todos.map((todo, i) => `    # TODO ${i + 1}: ${todo}`),
    "    return {}",
    "",
    "",
    'if __name__ == "__main__":',
    "    mcp.run()",
    "",
  ].join("\n");
}

/** Rows of a CSV as dicts of strings (like Python's csv.DictReader), picked by the first column. */
export function pickRows(csv: string, pick: RowPick): Array<Record<string, string>> {
  const { header, rows } = parseCsv(csv);
  const dicts = rows.map((row) => Object.fromEntries(header.map((h, i) => [h, row[i] ?? ""])));
  if (pick === "all") return dicts;
  const wanted = new Set(pick);
  const first = header[0];
  return first === undefined ? [] : dicts.filter((d) => wanted.has(d[first] as string));
}

export interface SampleTest {
  name: string;
  /** One list of row dicts per tool param. */
  input: Record<string, Array<Record<string, string>>>;
  expected: JsonValue;
}

export interface SampleTestsFile {
  tool: string;
  how: string;
  tests: SampleTest[];
}

/** tests/sample.json: the sample cases' inputs and expected results. Hidden cases never appear. */
export function buildSampleTests(
  tool: PublicTool,
  tests: ToolTest[],
  dataFiles: Array<{ name: string; content: string }>
): SampleTestsFile {
  const csvByFile = new Map(dataFiles.map((f) => [f.name.replace(/\.csv$/, ""), f.content]));
  return {
    tool: tool.name,
    how: `Each test calls ${tool.name}(**input) and compares the result with expected: numbers within 0.005, dict key order ignored, list order significant.`,
    tests: tests
      .filter((t) => t.sample)
      .map((t) => ({
        name: t.name,
        input: Object.fromEntries(
          tool.params.map((p) => [
            p.name,
            pickRows(csvByFile.get(p.file) ?? "", t.rows[p.name] ?? "all"),
          ])
        ),
        expected: t.expected,
      })),
  };
}
