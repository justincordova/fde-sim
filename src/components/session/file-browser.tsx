"use client";

import {
  Braces,
  ChevronDown,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  Lock,
  type LucideIcon,
  Sheet,
} from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { cn } from "@/utils/cn";

export interface BrowserFile {
  id: string;
  /** Path as the candidate sees it, e.g. `data/payments.csv`. */
  path: string;
  kind: "text" | "table" | "code" | "json";
  /** Facts shown in the open file's header, e.g. "1,148 rows · 6 columns". */
  meta?: string;
  /** A compact fact on the right of the file's row, e.g. "1,148". */
  rowMeta?: string;
  readOnly?: boolean;
  /** Extra items on the right of the open file's header (save state, lint). */
  headerExtra?: ReactNode;
  render: () => ReactNode;
}

const ICONS: Record<BrowserFile["kind"], { icon: LucideIcon; tone: string }> = {
  code: { icon: FileCode2, tone: "text-ledger" },
  table: { icon: Sheet, tone: "text-ink-muted" },
  json: { icon: Braces, tone: "text-flag" },
  text: { icon: FileText, tone: "text-ink-faint" },
};

interface Group {
  folder: string | null;
  files: BrowserFile[];
}

/** Folders first (in the order they first appear), then files at the root. */
function groupByFolder(files: BrowserFile[]): Group[] {
  const folders = new Map<string, BrowserFile[]>();
  const root: BrowserFile[] = [];
  for (const file of files) {
    const slash = file.path.lastIndexOf("/");
    if (slash < 0) {
      root.push(file);
      continue;
    }
    const folder = file.path.slice(0, slash);
    folders.set(folder, [...(folders.get(folder) ?? []), file]);
  }
  return [
    ...[...folders].map(([folder, list]) => ({ folder, files: list })),
    { folder: null, files: root },
  ];
}

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

function FileRow({
  file,
  active,
  nested,
  onOpen,
}: {
  file: BrowserFile;
  active: boolean;
  nested: boolean;
  onOpen: () => void;
}) {
  const { icon: Icon, tone } = ICONS[file.kind];
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onOpen}
      title={file.path}
      className={cn(
        "flex h-[30px] w-full items-center gap-2 rounded-md pr-2 text-left text-[13px] transition-colors duration-100",
        nested ? "pl-[42px]" : "pl-[26px]",
        active ? "bg-ink/[0.07] text-ink" : "text-ink-muted hover:bg-ink/[0.04] hover:text-ink"
      )}
    >
      <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", tone)} strokeWidth={1.8} />
      <span className="min-w-0 flex-1 truncate font-mono">{baseName(file.path)}</span>
      {file.rowMeta && (
        <span className="shrink-0 font-mono text-[10.5px] text-ink-faint tabular-nums">
          {file.rowMeta}
        </span>
      )}
    </button>
  );
}

/** The open file's path as a breadcrumb, with its facts and any extra controls. */
function FileHeader({ file }: { file: BrowserFile }) {
  const parts = file.path.split("/");
  return (
    <div className="flex h-9 shrink-0 items-center gap-3 border-b border-rule px-3">
      <p className="flex min-w-0 items-center gap-1 truncate font-mono text-[12px]">
        {parts.map((part, i) => (
          // A path's segments are fixed for the open file, so position is a stable key.
          // biome-ignore lint/suspicious/noArrayIndexKey: path segments never reorder
          <Fragment key={i}>
            {i > 0 && <span className="text-ink-faint/70">/</span>}
            <span className={i === parts.length - 1 ? "text-ink" : "text-ink-faint"}>{part}</span>
          </Fragment>
        ))}
      </p>
      {file.meta && <span className="shrink-0 text-[11.5px] text-ink-faint">{file.meta}</span>}
      {file.readOnly && (
        <span className="flex shrink-0 items-center gap-1 text-[11.5px] text-ink-faint">
          <Lock aria-hidden="true" className="size-3" strokeWidth={2} />
          Read-only
        </span>
      )}
      <span className="flex-1" />
      {file.headerExtra}
    </div>
  );
}

/** A file tree on the left (folders collapse) and the open file on the right. */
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
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const current = files.find((f) => f.id === openId) ?? files[0];

  const toggleFolder = (folder: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });

  return (
    <div className="flex h-full min-h-0">
      <nav
        aria-label={label}
        className="flex w-[220px] shrink-0 flex-col gap-px overflow-y-auto border-r border-rule bg-sheet-2/30 p-1.5"
      >
        {groupByFolder(files).map(({ folder, files: list }) =>
          folder === null ? (
            list.map((file) => (
              <FileRow
                key={file.id}
                file={file}
                nested={false}
                active={file.id === current?.id}
                onOpen={() => setOpenId(file.id)}
              />
            ))
          ) : (
            <div key={folder} className="relative">
              <button
                type="button"
                aria-expanded={!collapsed.has(folder)}
                onClick={() => toggleFolder(folder)}
                className="flex h-[30px] w-full items-center gap-1.5 rounded-md px-2 text-left text-[13px] text-ink-muted transition-colors hover:bg-ink/[0.04] hover:text-ink"
              >
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-3 shrink-0 text-ink-faint transition-transform duration-150",
                    collapsed.has(folder) && "-rotate-90"
                  )}
                  strokeWidth={2.2}
                />
                {collapsed.has(folder) ? (
                  <Folder
                    aria-hidden="true"
                    className="size-3.5 text-ink-faint"
                    strokeWidth={1.8}
                  />
                ) : (
                  <FolderOpen
                    aria-hidden="true"
                    className="size-3.5 text-ink-faint"
                    strokeWidth={1.8}
                  />
                )}
                <span className="font-mono">{folder}</span>
              </button>
              {!collapsed.has(folder) && (
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1 left-[33px] w-px bg-rule"
                  />
                  {list.map((file) => (
                    <FileRow
                      key={file.id}
                      file={file}
                      nested
                      active={file.id === current?.id}
                      onOpen={() => setOpenId(file.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        )}
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {current && (
          <div key={current.id} className="flex min-h-0 flex-1 animate-fade-in flex-col">
            <FileHeader file={current} />
            <div className="flex min-h-0 flex-1 flex-col">{current.render()}</div>
          </div>
        )}
      </div>
    </div>
  );
}
