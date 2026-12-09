import type { PublicScenario } from "@/lib/scenarios/store";

/** The tool to build: its signature, what it returns and the steps. How it's tested is shown in full. */
export function ToolSpec({ scenario }: { scenario: PublicScenario }) {
  const tool = scenario.tool;
  return (
    <details
      open
      className="disclosure rounded-xl border border-rule bg-sheet px-4 py-3 text-[13px] shadow-card"
    >
      <summary className="text-[14px] font-semibold">The tool</summary>
      <div className="mt-2 grid gap-2 leading-relaxed">
        <p>
          Fill in <code className="font-mono">{tool.name}</code> in{" "}
          <code className="font-mono">server.py</code>. Each argument is a list of dicts of strings,
          one per CSV row:{" "}
          {tool.params.map((p, i) => (
            <span key={p.name}>
              {i > 0 && ", "}
              <code className="font-mono">{p.name}</code> from{" "}
              <code className="font-mono">data/{p.file}.csv</code>
            </span>
          ))}
          .
        </p>
        <p className="whitespace-pre-wrap text-ink-muted">{tool.docstring}</p>
        <p className="text-ink-muted">
          Tests import <code className="font-mono">server.py</code> and call the function directly.
          Results must match: numbers within 0.005, dict key order ignored, list order significant.
          The sample cases are in <code className="font-mono">tests/sample.json</code>; hidden tests
          run when you hand in.
        </p>
      </div>
    </details>
  );
}
