import type { PublicScenario } from "@/lib/scenarios/store";

/** The Part 2 task: the tool to build, how it's checked and what's scored. */
export function ToolSpec({ scenario }: { scenario: PublicScenario }) {
  const tool = scenario.tool;
  return (
    <article className="max-w-[72ch] px-1 py-1 text-[14px] leading-relaxed">
      <h2 className="text-[17px] font-semibold tracking-[-0.015em]">Build one tool</h2>
      <p className="mt-2">
        Fill in <code className="font-mono">{tool.name}</code> in{" "}
        <code className="font-mono">server.py</code>, step by step. The steps are the TODO comments.
        Each argument is a list of dicts of strings, one per CSV row:{" "}
        {tool.params.map((p, i) => (
          <span key={p.name}>
            {i > 0 && ", "}
            <code className="font-mono">{p.name}</code> from{" "}
            <code className="font-mono">data/{p.file}.csv</code>
          </span>
        ))}
        .
      </p>
      <p className="mt-2 text-ink-muted">
        Your plan from Part 1 decides the rules, such as what makes two rows the same. You can use
        the coach's code or write your own.
      </p>

      <h3 className="mt-5 text-[14px] font-semibold">What it returns</h3>
      <p className="mt-1 whitespace-pre-wrap text-ink-muted">{tool.docstring}</p>

      <h3 className="mt-5 text-[14px] font-semibold">How it's checked</h3>
      <p className="mt-1 text-ink-muted">
        Tests import <code className="font-mono">server.py</code> and call the function directly.
        Results must match: numbers within 0.005, dict key order ignored, list order significant.
        The sample cases are in <code className="font-mono">tests/sample.json</code>. Hidden tests
        built from the same extract run when you hand in or the clock ends.
      </p>

      <h3 className="mt-5 text-[14px] font-semibold">What's scored</h3>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-muted">
        <li>How you break the problem down</li>
        <li>The questions you ask the coach</li>
        <li>How you check your work</li>
        <li>How many hidden tests pass</li>
      </ul>
    </article>
  );
}
