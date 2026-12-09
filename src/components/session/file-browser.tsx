"use client";

import { FileCode2, FileSpreadsheet, FileText } from "lucide-react";
import { type ReactNode, useState } from "react";
import { cn } from "@/utils/cn";

export interface BrowserFile {
  id: string;
  /** Shown in the list, e.g. `data/payments.csv`. */
  name: string;
  kind: "text" | "table" | "code";
  /** A short note under the name, e.g. "editable" or "read-only". */
  note?: string;
  render: () => ReactNode;
}

const ICONS = { text: FileText, table: FileSpreadsheet, code: FileCode2 } as const;

/** A list of files on the left and the open file on the right. */
export function FileBrowser({
  files,
  initial,
  label = "Files",
}: {
  files: BrowserFile[];
  initial?: string;
  label?: string;
}) {
  const [openId, setOpenId] = useState(initial ?? files[0]?.id ?? "");
  const current = files.find((f) => f.id === openId) ?? files[0];

  return (
    <div className="flex h-full min-h-0">
      <nav
        aria-label={label}
        className="flex w-[188px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-rule bg-sheet-2/40 p-2"
      >
        {files.map((file) => {
          const Icon = ICONS[file.kind];
          const active = file.id === current?.id;
          return (
            <button
              key={file.id}
              type="button"
              aria-current={active ? "true" : undefined}
              onClick={() => setOpenId(file.id)}
              className={cn(
                "flex items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors duration-150",
                active
                  ? "bg-ledger/10 text-ink"
                  : "text-ink-muted hover:bg-ink/[0.05] hover:text-ink"
              )}
            >
              <Icon className="mt-[3px] size-3.5 shrink-0" strokeWidth={1.8} />
              <span className="min-w-0">
                <span className="block truncate font-mono text-[12.5px]">{file.name}</span>
                {file.note && (
                  <span className="block text-[11.5px] text-ink-faint">{file.note}</span>
                )}
              </span>
            </button>
          );
        })}
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {current && (
          <div key={current.id} className="flex min-h-0 flex-1 animate-fade-in flex-col">
            {current.render()}
          </div>
        )}
      </div>
    </div>
  );
}
