"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Kbd, useModKey } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusMark } from "@/components/ui/status-mark";
import { toast } from "@/components/ui/toast";
import type { TestRunDetail } from "@/lib/sessions/part2";
import type { PublicSession } from "@/lib/sessions/view";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";
import type { LintResult } from "../../../shared/runner.ts";
import { CoachChat } from "./coach-chat";
import type { EditorHandle } from "./code-editor";
import { DeliverableEditor, SaveIndicator, useSaveErrorToast } from "./deliverable-editor";
import { type BrowserFile, FileBrowser } from "./file-browser";
import { Brief, DataFileView, useDataPreviews } from "./materials";
import { TabWorkspace, type WorkspaceTab } from "./tab-workspace";
import { TestResults } from "./test-results";
import { ToolSpec } from "./tool-spec";
import { useDeliverable } from "./use-session";

const CodeEditor = dynamic(() => import("./code-editor").then((m) => m.CodeEditor), {
  ssr: false,
  loading: () => <EditorSkeleton />,
});

/** Shaped like code: a gutter and lines of varying length. */
export function EditorSkeleton() {
  const widths = ["w-2/5", "w-3/5", "w-1/4", "w-1/2", "w-2/3", "w-1/3", "w-3/5", "w-1/5"];
  return (
    <div className="grid gap-2.5 p-4 pl-14" aria-busy="true">
      <span className="sr-only" role="status">
        Loading the editor
      </span>
      {widths.map((w, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholder lines
        <Skeleton key={i} className={`h-3 ${w}`} />
      ))}
    </div>
  );
}

/** Checks server.py for syntax errors a moment after typing stops, like an editor's lint line. */
function useLint(sessionId: string, code: string, enabled: boolean) {
  const [lint, setLint] = useState<LintResult | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api<LintResult>(`/api/sessions/${sessionId}/lint`, {
        method: "POST",
        body: { code },
        signal: controller.signal,
      })
        .then(setLint)
        .catch(() => undefined);
    }, 900);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [sessionId, code, enabled]);
  return lint;
}

function LintLine({ lint }: { lint: LintResult | null }) {
  if (!lint) return null;
  return (
    <span
      className={cn(
        "flex min-w-0 animate-fade-in items-center gap-1.5 truncate font-mono text-[12px]",
        lint.ok ? "text-ink-muted" : "text-stop"
      )}
    >
      <StatusMark status={lint.ok ? "ok" : "fail"} className="size-3.5" />
      <span className="truncate">{lint.message}</span>
    </span>
  );
}

function SampleJson({ sessionId }: { sessionId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ files: Array<{ path: string; content: string | null }> }>(
      `/api/sessions/${sessionId}/workspace`
    )
      .then((r) => setText(r.files.find((f) => f.path === "tests/sample.json")?.content ?? ""))
      .catch((err: Error) => setError(err.message));
  }, [sessionId]);
  return (
    <div className="h-full overflow-auto p-4">
      {error ? (
        <p className="text-[14px] text-stop">Couldn't load the sample tests: {error}</p>
      ) : text === null ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <pre className="rounded-lg border border-rule bg-code p-3 font-mono text-[12px] leading-relaxed text-code-ink">
          {text}
        </pre>
      )}
    </div>
  );
}

export function Part2View({
  session,
  tabId,
  serverNow,
  onConflict,
  sendCoach,
}: {
  session: PublicSession;
  tabId: string;
  serverNow: () => number;
  onConflict: () => void;
  sendCoach: (message: string, serverPy: string) => Promise<void>;
}) {
  const editable = session.access.editor === "use";
  const main = useDeliverable({
    sessionId: session.id,
    name: "serverPy",
    serverText: session.deliverables.serverPy.text,
    serverRevision: session.deliverables.serverPy.revision,
    editable,
    tabId,
    serverNow,
    deadline: session.part2.deadline,
    onConflict,
  });
  const codeRef = useRef(main.text);
  codeRef.current = main.text;
  const editorRef = useRef<EditorHandle | null>(null);
  const [run, setRun] = useState<TestRunDetail | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const mod = useModKey();
  const lint = useLint(session.id, main.text, editable);
  const { previews, error } = useDataPreviews(session.id);
  useSaveErrorToast(main.state, main.message, "server.py");

  const lastRunNumber = session.runs.at(-1)?.n;
  useEffect(() => {
    if (lastRunNumber === undefined || run) return;
    api<TestRunDetail>(`/api/sessions/${session.id}/runs/${lastRunNumber}`)
      .then(setRun)
      .catch(() => undefined);
  }, [lastRunNumber, run, session.id]);

  const doRun = useCallback(async () => {
    if (!editable || running) return;
    setRunning(true);
    setRunError(null);
    try {
      await main.flush();
      const result = await api<TestRunDetail>(`/api/sessions/${session.id}/tests`, {
        method: "POST",
        body: { code: codeRef.current },
      });
      setRun(result);
      (result.passed === result.total ? toast.success : toast.info)(
        result.passed === result.total
          ? `All ${result.total} sample tests passed`
          : `${result.passed} of ${result.total} sample tests passed`,
        { key: "sample-run" }
      );
    } catch (err) {
      setRunError((err as Error).message);
    } finally {
      setRunning(false);
    }
  }, [editable, running, main, session.id]);

  const insert = useCallback(
    (code: string, mode: "insert" | "replace", at: string) => {
      const handle = editorRef.current;
      if (!handle) return;
      if (mode === "insert") handle.insertAtCursor(code);
      else handle.replaceAll(code);
      void api(`/api/sessions/${session.id}/events`, {
        method: "POST",
        body: { type: "coach-insert", mode, coachMessageAt: at, lines: code.split("\n").length },
      }).catch(() => undefined);
    },
    [session.id]
  );

  const runButton = (
    <Button
      variant="primary"
      onClick={() => void doRun()}
      disabled={!editable}
      busy={running}
      aria-keyshortcuts="Meta+Enter Control+Enter"
    >
      Run sample tests
      <span className="flex gap-0.5" aria-hidden="true">
        <Kbd className="border-on-accent/20 bg-on-accent/15 text-on-accent/85">{mod}</Kbd>
        <Kbd className="border-on-accent/20 bg-on-accent/15 text-on-accent/85">↵</Kbd>
      </span>
    </Button>
  );

  const serverFile = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-rule px-3">
        <span className="font-mono text-[13px] font-medium">server.py</span>
        {editable ? (
          <SaveIndicator state={main.state} />
        ) : (
          <span className="text-[12px] text-ink-faint">Read-only</span>
        )}
        <span className="ml-auto min-w-0">
          <LintLine lint={lint} />
        </span>
      </div>
      {main.message && (
        <p className="animate-fade-in border-b border-rule px-3 py-1.5 text-[13px] text-flag">
          {main.message}
        </p>
      )}
      <div className="min-h-0 flex-1">
        <CodeEditor
          value={main.text}
          readOnly={!editable}
          onChange={main.change}
          onRun={() => void doRun()}
          onPaste={(length) =>
            void api(`/api/sessions/${session.id}/events`, {
              method: "POST",
              body: { type: "paste", target: "serverPy", length },
            }).catch(() => undefined)
          }
          onReady={(handle) => {
            editorRef.current = handle;
          }}
        />
      </div>
    </div>
  );

  const files: BrowserFile[] = [
    {
      id: "task",
      name: "task.md",
      kind: "text",
      note: "What to build",
      render: () => (
        <div className="h-full overflow-auto p-4">
          <ToolSpec scenario={session.scenario} />
        </div>
      ),
    },
    {
      id: "server",
      name: "server.py",
      kind: "code",
      note: editable ? "Editable" : "Read-only",
      render: () => serverFile,
    },
    {
      id: "sample",
      name: "tests/sample.json",
      kind: "code",
      note: "Read-only",
      render: () => <SampleJson sessionId={session.id} />,
    },
    ...session.scenario.files.map(
      (f): BrowserFile => ({
        id: `data-${f.name}`,
        name: `data/${f.name}.csv`,
        kind: "table",
        note: previews
          ?.find((p) => p.name === f.name)
          ?.rowCount.toLocaleString()
          .concat(" rows"),
        render: () => <DataFileView name={f.name} previews={previews} error={error} />,
      })
    ),
    {
      id: "brief",
      name: "brief.txt",
      kind: "text",
      note: `From ${session.scenario.persona.name}`,
      render: () => (
        <div className="h-full overflow-auto p-4">
          <Brief scenario={session.scenario} />
        </div>
      ),
    },
  ];

  const tabs: WorkspaceTab[] = [
    {
      id: "files",
      label: "Files",
      render: () => <FileBrowser files={files} initial="server" />,
    },
    {
      id: "coach",
      label: "Coach",
      render: () => (
        <div className="flex h-full min-h-0 flex-col p-4">
          <CoachChat
            session={session}
            currentCode={() => codeRef.current}
            send={sendCoach}
            onInsert={insert}
          />
        </div>
      ),
    },
    {
      id: "tests",
      label: "Tests",
      render: () => (
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-14 shrink-0 items-center gap-3 border-b border-rule px-4">
            {runButton}
            <span className="text-[12.5px] text-ink-faint">
              Runs tests/sample.json against server.py
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {runError && (
              <p
                role="alert"
                className="animate-fade-in border-b border-rule bg-stop-soft px-4 py-2 text-[13px] text-stop"
              >
                {runError}
              </p>
            )}
            <TestResults run={run} running={running} mod={mod} />
          </div>
        </div>
      ),
    },
    {
      id: "plan",
      label: "Plan",
      render: () => (
        <div className="flex h-full min-h-0 flex-col p-4">
          <DeliverableEditor
            sessionId={session.id}
            name="plan"
            label="Your Part 1 plan"
            hint="Read-only. It decides the rules your tool follows."
            placeholder=""
            serverText={session.deliverables.plan.text}
            serverRevision={session.deliverables.plan.revision}
            editable={false}
            tabId={tabId}
            serverNow={serverNow}
            deadline={null}
            onConflict={onConflict}
          />
        </div>
      ),
    },
  ];

  return (
    <div className="flex h-[calc(100vh-65px)] animate-fade-in flex-col">
      <TabWorkspace
        tabs={tabs}
        storageKey={`fde-sim:tabs:${session.id}:part2`}
        defaultOpen={["files", "coach"]}
        defaultSplit={60}
      />
    </div>
  );
}
