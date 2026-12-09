"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Kbd, useModKey } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import type { RunDetail } from "@/lib/sessions/part2";
import type { PublicSession } from "@/lib/sessions/view";
import { api } from "@/utils/api-client";
import { AssistantChat } from "./assistant-chat";
import { ClientChat } from "./client-chat";
import { CoachChat } from "./coach-chat";
import type { EditorHandle } from "./code-editor";
import { DeliverableEditor, SaveIndicator, useSaveErrorToast } from "./deliverable-editor";
import { Materials } from "./materials";
import { OutputRequirements } from "./output-requirements";
import { NOTE_HINT, PLAN_HINT } from "./part1-view";
import { RunResults } from "./run-results";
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

type SideTab = "coach" | "summary" | "plan" | "note" | "materials" | "transcripts";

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
  sendCoach: (message: string, mainPy: string) => Promise<void>;
}) {
  const editable = session.access.editor === "use";
  const main = useDeliverable({
    sessionId: session.id,
    name: "mainPy",
    serverText: session.deliverables.mainPy.text,
    serverRevision: session.deliverables.mainPy.revision,
    editable,
    tabId,
    serverNow,
    deadline: session.part2.deadline,
    onConflict,
  });
  const codeRef = useRef(main.text);
  codeRef.current = main.text;
  const editorRef = useRef<EditorHandle | null>(null);
  const [run, setRun] = useState<RunDetail | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [tab, setTab] = useState<SideTab>("coach");
  const mod = useModKey();
  useSaveErrorToast(main.state, main.message, "main.py");

  const lastRunNumber = session.runs.at(-1)?.n;
  useEffect(() => {
    if (lastRunNumber === undefined || run) return;
    api<RunDetail>(`/api/sessions/${session.id}/runs/${lastRunNumber}`)
      .then(setRun)
      .catch(() => undefined);
  }, [lastRunNumber, run, session.id]);

  const doRun = useCallback(async () => {
    if (!editable || running) return;
    setRunning(true);
    setRunError(null);
    try {
      await main.flush();
      setRun(
        await api<RunDetail>(`/api/sessions/${session.id}/run`, {
          method: "POST",
          body: { code: codeRef.current },
        })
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
      toast.success(mode === "insert" ? "Inserted at the cursor" : "Editor replaced", {
        key: "coach-insert",
        description: `Undo with ${mod}Z in the editor.`,
      });
      void api(`/api/sessions/${session.id}/events`, {
        method: "POST",
        body: { type: "coach-insert", mode, coachMessageAt: at, lines: code.split("\n").length },
      }).catch(() => undefined);
    },
    [session.id, mod]
  );

  const tabs: Array<{ id: SideTab; label: string }> = [
    { id: "coach", label: "Coach" },
    { id: "summary", label: "Summary" },
    { id: "plan", label: "Plan" },
    { id: "note", label: "Note" },
    { id: "materials", label: "Brief and data" },
    { id: "transcripts", label: "Part 1 chats" },
  ];

  return (
    <div className="mx-auto grid h-[calc(100vh-65px)] max-w-[1600px] animate-fade-in grid-cols-[minmax(0,58fr)_minmax(0,42fr)] gap-6 px-6 pt-5 pb-4">
      <section aria-label="Code" className="flex min-h-0 flex-col">
        <div className="mb-2 flex items-center justify-between">
          <p className="flex items-baseline gap-3">
            <span className="font-mono text-[14px] font-medium">main.py</span>
            {editable ? (
              <SaveIndicator state={main.state} />
            ) : (
              <span className="text-[12px] text-ink-faint">Read-only</span>
            )}
          </p>
          <Button
            variant="primary"
            onClick={() => void doRun()}
            disabled={!editable}
            busy={running}
            aria-keyshortcuts="Meta+Enter Control+Enter"
          >
            Run
            <span className="flex gap-0.5" aria-hidden="true">
              <Kbd className="border-on-accent/20 bg-on-accent/15 text-on-accent/85">{mod}</Kbd>
              <Kbd className="border-on-accent/20 bg-on-accent/15 text-on-accent/85">↵</Kbd>
            </span>
          </Button>
        </div>
        {main.message && (
          <p className="mb-2 animate-fade-in text-[13px] text-flag">{main.message}</p>
        )}
        <div className="min-h-0 flex-[3] overflow-hidden rounded-xl border border-rule bg-sheet shadow-card transition-[border-color,box-shadow] duration-150 focus-within:border-ledger focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ledger)_16%,transparent)]">
          <CodeEditor
            value={main.text}
            readOnly={!editable}
            onChange={main.change}
            onRun={() => void doRun()}
            onPaste={(length) =>
              void api(`/api/sessions/${session.id}/events`, {
                method: "POST",
                body: { type: "paste", target: "mainPy", length },
              }).catch(() => undefined)
            }
            onReady={(handle) => {
              editorRef.current = handle;
            }}
          />
        </div>
        <div className="mt-3 min-h-0 flex-[2] overflow-auto rounded-xl border border-rule bg-sheet shadow-card">
          {runError && (
            <p
              role="alert"
              className="animate-fade-in border-b border-rule bg-stop-soft px-3 py-2 text-[13px] text-stop"
            >
              {runError}
            </p>
          )}
          <RunResults run={run} running={running} mod={mod} />
        </div>
      </section>

      <section aria-label="Tools" className="flex min-h-0 flex-col gap-3">
        <OutputRequirements scenario={session.scenario} />
        <Tabs
          label="Tools"
          items={tabs}
          value={tab}
          onChange={setTab}
          className="flex-1 rounded-xl border border-rule bg-sheet shadow-card [&>[role=tablist]]:px-3"
        >
          <div className="h-full px-4 pt-3 pb-4">
            {tab === "coach" && (
              <CoachChat
                session={session}
                currentCode={() => codeRef.current}
                send={sendCoach}
                onInsert={insert}
              />
            )}
            {tab === "summary" && (
              <DeliverableEditor
                sessionId={session.id}
                name="summary"
                label="Summary"
                hint="What the tool does, how to run it, assumptions and known limits."
                placeholder={"What it does:\nHow to run it:\nAssumptions:\nKnown limits:"}
                serverText={session.deliverables.summary.text}
                serverRevision={session.deliverables.summary.revision}
                editable={session.access.summary === "use"}
                tabId={tabId}
                serverNow={serverNow}
                deadline={session.part2.deadline}
                onConflict={onConflict}
              />
            )}
            {tab === "plan" && (
              <DeliverableEditor
                sessionId={session.id}
                name="plan"
                label="Plan"
                hint={PLAN_HINT}
                placeholder=""
                serverText={session.deliverables.plan.text}
                serverRevision={session.deliverables.plan.revision}
                editable={false}
                tabId={tabId}
                serverNow={serverNow}
                deadline={null}
                onConflict={onConflict}
              />
            )}
            {tab === "note" && (
              <DeliverableEditor
                sessionId={session.id}
                name="note"
                label="Note to client"
                hint={NOTE_HINT}
                placeholder=""
                serverText={session.deliverables.note.text}
                serverRevision={session.deliverables.note.revision}
                editable={false}
                tabId={tabId}
                serverNow={serverNow}
                deadline={null}
                onConflict={onConflict}
              />
            )}
            {tab === "materials" && (
              <Materials sessionId={session.id} scenario={session.scenario} />
            )}
            {tab === "transcripts" && <Transcripts session={session} />}
          </div>
        </Tabs>
      </section>
    </div>
  );
}

function Transcripts({ session }: { session: PublicSession }) {
  const [which, setWhich] = useState<"client" | "assistant">("client");
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-3 flex gap-2">
        <Button
          variant={which === "client" ? "secondary" : "quiet"}
          onClick={() => setWhich("client")}
        >
          {session.scenario.persona.name}
        </Button>
        <Button
          variant={which === "assistant" ? "secondary" : "quiet"}
          onClick={() => setWhich("assistant")}
        >
          Data assistant
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        {which === "client" ? (
          <ClientChat session={session} send={async () => undefined} />
        ) : (
          <AssistantChat session={session} ask={async () => undefined} />
        )}
      </div>
    </div>
  );
}
