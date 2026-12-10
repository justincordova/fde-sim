"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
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
  // The table scrolls inside the pane on both axes, so the header row stays visible and the
  // horizontal scrollbar sits at the bottom of the pane, not below the last row.
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {preview.rows.length < preview.rowCount && (
        <p className="mb-2 shrink-0 text-[13px] text-ink-muted">
          Showing the first {preview.rows.length.toLocaleString()} of{" "}
          {preview.rowCount.toLocaleString()} rows.
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-rule bg-sheet">
        <table className="border-separate border-spacing-0 font-mono text-[12px] leading-tight">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky top-0 z-10 border-b border-rule bg-paper px-2 py-1.5 text-right font-normal text-ink-faint"
              >
                #
              </th>
              {preview.columns.map((c) => (
                <th
                  key={c}
                  scope="col"
                  className="sticky top-0 z-10 border-b border-rule bg-paper px-2.5 py-1.5 text-left font-medium whitespace-nowrap"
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

/** "1,148 rows · 6 columns" for a file's header, or undefined while loading. */
export function previewFacts(previews: DataPreview[] | null, name: string) {
  const p = previews?.find((x) => x.name === name);
  if (!p) return { meta: undefined, rowMeta: undefined };
  return {
    meta: `${p.rowCount.toLocaleString()} rows · ${p.columns.length} columns`,
    rowMeta: p.rowCount.toLocaleString(),
  };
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
    <div className="flex min-h-0 flex-1 flex-col p-4">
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
