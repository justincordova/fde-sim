"use client";

import { useEffect, useState } from "react";
import type { DataPreview, PublicScenario } from "@/lib/scenarios/store";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";

export function Brief({ scenario }: { scenario: PublicScenario }) {
  return (
    <article className="rounded-md border border-rule bg-sheet px-7 py-6">
      <header className="border-b border-rule pb-3 text-[13px] text-ink-muted">
        <p>
          <span className="text-ink-faint">From</span> {scenario.persona.name},{" "}
          {scenario.persona.title}, {scenario.persona.company}
        </p>
        <p className="mt-0.5">
          <span className="text-ink-faint">Subject</span> {scenario.title}
        </p>
      </header>
      <div className="mt-4 max-w-[70ch] text-[15px] leading-[1.65] whitespace-pre-wrap">
        {scenario.brief}
      </div>
      <ul className="mt-5 grid gap-1 border-t border-rule pt-3 text-[13px] text-ink-muted">
        {scenario.files.map((file) => (
          <li key={file.name}>
            <span className="font-mono text-ink">{file.name}.csv</span> {file.description}
          </li>
        ))}
      </ul>
    </article>
  );
}

function DataTable({ preview }: { preview: DataPreview }) {
  return (
    <div>
      <p className="mb-2 text-[13px] text-ink-muted">
        <span className="font-mono text-ink">{preview.name}.csv</span>:{" "}
        {preview.rowCount.toLocaleString()} rows, {preview.columns.length} columns. Showing the
        first {Math.min(preview.rows.length, preview.rowCount)}.
      </p>
      <div className="max-h-[calc(100vh-260px)] overflow-auto rounded-md border border-rule bg-sheet">
        <table className="border-collapse font-mono text-[12px] leading-tight">
          <thead className="sticky top-0 bg-paper">
            <tr>
              <th
                scope="col"
                className="border-b border-rule px-2 py-1.5 text-right font-normal text-ink-faint"
              >
                #
              </th>
              {preview.columns.map((c) => (
                <th
                  key={c}
                  scope="col"
                  className="border-b border-rule px-2.5 py-1.5 text-left font-medium whitespace-nowrap"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((row, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are a fixed preview and never reorder
              <tr key={i} className="odd:bg-paper/40">
                <td className="px-2 py-1 text-right text-ink-faint">{i + 1}</td>
                {row.map((cell, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  <td key={j} className="px-2.5 py-1 whitespace-pre">
                    {cell === "" ? <span className="text-ink-faint/60">·</span> : cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Brief plus a preview of each data file. No search, sort or filter: counting is done with the assistant or code. */
export function Materials({
  sessionId,
  scenario,
}: {
  sessionId: string;
  scenario: PublicScenario;
}) {
  const [tab, setTab] = useState("brief");
  const [previews, setPreviews] = useState<DataPreview[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ files: DataPreview[] }>(`/api/sessions/${sessionId}/data`)
      .then((r) => setPreviews(r.files))
      .catch((err: Error) => setError(err.message));
  }, [sessionId]);

  const tabs = [
    { id: "brief", label: "Brief" },
    ...scenario.files.map((f) => ({ id: f.name, label: `${f.name}.csv` })),
  ];
  const preview = previews?.find((p) => p.name === tab);

  return (
    <section aria-label="Materials" className="flex min-h-0 flex-col">
      <div role="tablist" aria-label="Materials" className="flex gap-1 border-b border-rule">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-[13px]",
              t.id !== "brief" && "font-mono",
              tab === t.id
                ? "border-ledger font-medium text-ink"
                : "border-transparent text-ink-muted hover:text-ink"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto pt-4 pr-1">
        {tab === "brief" ? (
          <Brief scenario={scenario} />
        ) : error ? (
          <p className="text-[14px] text-stop">{error}</p>
        ) : preview ? (
          <DataTable preview={preview} />
        ) : (
          <p className="text-[14px] text-ink-faint">Loading…</p>
        )}
      </div>
    </section>
  );
}
