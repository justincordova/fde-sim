"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import type { DataPreview, PublicScenario } from "@/lib/scenarios/store";
import { api } from "@/utils/api-client";

export function Brief({ scenario }: { scenario: PublicScenario }) {
  return (
    <article className="px-3 py-2">
      <header className="border-b border-rule pb-3 text-[13px] text-ink-muted">
        <p>
          <span className="text-ink-faint">From</span> {scenario.persona.name},{" "}
          {scenario.persona.title}, {scenario.persona.company}
        </p>
        <p className="mt-0.5">
          <span className="text-ink-faint">Subject</span> {scenario.title}
        </p>
      </header>
      <div className="mt-4 max-w-[70ch] text-[15px] leading-[1.65] break-words whitespace-pre-wrap">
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

export function DataTable({ preview }: { preview: DataPreview }) {
  return (
    <div>
      <p className="mb-2 text-[13px] text-ink-muted">
        <span className="font-mono text-ink">{preview.name}.csv</span>:{" "}
        {preview.rowCount.toLocaleString()} rows, {preview.columns.length} columns. Showing the
        first {Math.min(preview.rows.length, preview.rowCount)}.
      </p>
      <div className="overflow-auto rounded-lg border border-rule bg-sheet">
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
              <tr key={i} className="odd:bg-paper/40 hover:bg-ledger-soft/40">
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

/** Loads the preview of each data file once per session. */
export function useDataPreviews(sessionId: string) {
  const [previews, setPreviews] = useState<DataPreview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ files: DataPreview[] }>(`/api/sessions/${sessionId}/data`)
      .then((r) => setPreviews(r.files))
      .catch((err: Error) => setError(err.message));
  }, [sessionId]);
  return { previews, error };
}

/** One data file's preview, with its loading and error states. */
export function DataFileView({
  name,
  previews,
  error,
}: {
  name: string;
  previews: DataPreview[] | null;
  error: string | null;
}) {
  const preview = previews?.find((p) => p.name === name);
  return (
    <div className="h-full overflow-auto p-4">
      {error ? (
        <p className="text-[14px] text-stop">Couldn't load the data preview: {error}</p>
      ) : preview ? (
        <DataTable preview={preview} />
      ) : (
        <TableSkeleton />
      )}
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
    ...scenario.files.map((f) => ({ id: f.name, label: `${f.name}.csv`, mono: true })),
  ];
  const preview = previews?.find((p) => p.name === tab);

  return (
    <section aria-label="Materials" className="flex min-h-0 flex-col">
      <Tabs
        label="Materials"
        items={tabs}
        value={tab}
        onChange={setTab}
        className="flex-1 rounded-xl border border-rule bg-sheet shadow-card [&>[role=tablist]]:px-3"
      >
        <div className="h-full overflow-auto p-4">
          {tab === "brief" ? (
            <Brief scenario={scenario} />
          ) : error ? (
            <p className="text-[14px] text-stop">Couldn't load the data preview: {error}</p>
          ) : preview ? (
            <DataTable preview={preview} />
          ) : (
            <TableSkeleton />
          )}
        </div>
      </Tabs>
    </section>
  );
}

function TableSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only" role="status">
        Loading the data preview
      </span>
      <Skeleton className="mb-3 h-3 w-80" />
      <div className="grid gap-1.5 rounded-md border border-rule bg-sheet p-2.5">
        {Array.from({ length: 12 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholder rows
          <Skeleton key={i} className="h-3.5 w-full" />
        ))}
      </div>
    </div>
  );
}
