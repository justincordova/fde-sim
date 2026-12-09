import type { PublicScenario } from "@/lib/scenarios/store";

/** Everything that affects output grading, shown in full. Nothing about the format is hidden. */
export function OutputRequirements({ scenario }: { scenario: PublicScenario }) {
  const c = scenario.outputContract;
  const columns = [
    ...c.keyColumns.map((k) => ({ name: k.name, meaning: k.meaning })),
    ...(c.groupColumn ? [{ name: c.groupColumn.name, meaning: c.groupColumn.meaning }] : []),
    ...c.valueColumns.map((v) => ({
      name: v.name,
      meaning: `${v.meaning}${v.type === "number" && v.tolerance > 0 ? ` (within ${v.tolerance})` : ""}`,
    })),
  ];
  return (
    <details
      open
      className="disclosure rounded-xl border border-rule bg-sheet px-4 py-3 text-[13px] shadow-card"
    >
      <summary className="text-[14px] font-semibold">Output requirements</summary>
      <div className="mt-2 grid gap-2 leading-relaxed">
        <p>
          Read{" "}
          {scenario.files.map((f, i) => (
            <span key={f.name}>
              {i > 0 && ", "}
              <code className="font-mono">data/{f.name}.csv</code>
            </span>
          ))}{" "}
          and write <code className="font-mono">output/result.csv</code>. {c.description}
        </p>
        <table className="w-full text-left">
          <thead className="text-ink-faint">
            <tr>
              <th scope="col" className="py-1 pr-3 font-normal">
                Column
              </th>
              <th scope="col" className="py-1 font-normal">
                Meaning
              </th>
            </tr>
          </thead>
          <tbody>
            {columns.map((col) => (
              <tr key={col.name} className="align-top">
                <td className="py-1 pr-3 font-mono">{col.name}</td>
                <td className="py-1 text-ink-muted">{col.meaning}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {c.mode === "group" && (
          <p className="text-ink-muted">
            Rows that belong together share a value in{" "}
            <code className="font-mono">{c.groupColumn?.name}</code>. Groups with a single row are
            ignored, so including or leaving out ungrouped rows doesn't matter. Column order and
            header case don't matter either.
          </p>
        )}
      </div>
    </details>
  );
}
