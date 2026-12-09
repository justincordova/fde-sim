"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { PLAN_PLACEHOLDER } from "@/lib/sessions/deliverable-checks";
import type { PublicSession } from "@/lib/sessions/view";
import { AssistantChat } from "./assistant-chat";
import { ClientChat } from "./client-chat";
import { NoteChecks, PlanChecks } from "./deliverable-checks";
import { DeliverableEditor } from "./deliverable-editor";
import { type BrowserFile, FileBrowser } from "./file-browser";
import { Brief, DataFileView, useDataPreviews } from "./materials";
import { TabWorkspace, type WorkspaceTab } from "./tab-workspace";

const GUIDE_KEYS = ["read", "ask", "count", "plan", "note"] as const;

export const PLAN_HINT = "The build spec you'll carry into Part 2, under the six headings.";
export const NOTE_HINT =
  "Plain language for the client: what you found, with numbers, and what's next.";

export interface WorkspaceProps {
  session: PublicSession;
  tabId: string;
  serverNow: () => number;
  onConflict: () => void;
  sendClient: (message: string) => Promise<void>;
  askAssistant: (question: string) => Promise<void>;
  markClientRead: () => Promise<void>;
}

/** The minute of Part 1 an ISO checkpoint falls on, or null with timers off. */
function checkpointMinute(session: PublicSession, at: string | null): number | null {
  const deadline = session.part1.deadline;
  if (!at || !deadline) return null;
  const length = session.timers.part1Minutes * 60_000;
  return Math.round((Date.parse(at) - (Date.parse(deadline) - length)) / 60_000);
}

function Guide({ session }: { session: PublicSession }) {
  const plan = checkpointMinute(session, session.checkpoints.plan);
  const note = checkpointMinute(session, session.checkpoints.note);
  return (
    <details className="disclosure relative mb-4 overflow-hidden rounded-xl border border-rule bg-sheet py-3 pr-4 pl-5 shadow-card before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-ledger">
      <summary className="text-[14px] font-medium">
        What to do
        <span className="ml-2 font-normal text-ink-muted">
          Everything is open from the start.
          {plan !== null &&
            note !== null &&
            ` Have a plan by minute ${plan} and a note by ${note}.`}
        </span>
      </summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-[14px] leading-relaxed">
        {GUIDE_KEYS.map((key) => (
          <li key={key}>{session.scenario.steps[key]}</li>
        ))}
      </ol>
    </details>
  );
}

export function Part1View({
  session,
  tabId,
  serverNow,
  onConflict,
  sendClient,
  askAssistant,
  markClientRead,
}: WorkspaceProps) {
  const a = session.access;
  const { previews, error } = useDataPreviews(session.id);
  const [clientVisible, setClientVisible] = useState(false);

  // Seeing the client chat with an unprompted message in it marks it read.
  const marking = useRef(false);
  useEffect(() => {
    if (!clientVisible || !session.clientUnread || marking.current) return;
    marking.current = true;
    void markClientRead().finally(() => {
      marking.current = false;
    });
  }, [clientVisible, session.clientUnread, markClientRead]);

  const files: BrowserFile[] = [
    {
      id: "brief",
      name: "brief.txt",
      kind: "text",
      note: `From ${session.scenario.persona.name}`,
      render: () => (
        <div className="h-full overflow-auto p-4">
          <Guide session={session} />
          <Brief scenario={session.scenario} />
        </div>
      ),
    },
    ...session.scenario.files.map(
      (f): BrowserFile => ({
        id: f.name,
        name: `data/${f.name}.csv`,
        kind: "table",
        note: previews
          ?.find((p) => p.name === f.name)
          ?.rowCount.toLocaleString()
          .concat(" rows"),
        render: () => <DataFileView name={f.name} previews={previews} error={error} />,
      })
    ),
  ];

  const pane = (children: ReactNode) => (
    <div className="flex h-full min-h-0 flex-col p-4">{children}</div>
  );

  const tabs: WorkspaceTab[] = [
    {
      id: "files",
      label: "Files",
      render: () => <FileBrowser files={files} />,
    },
    {
      id: "client",
      label: session.scenario.persona.name.split(" ")[0] ?? "Client",
      attention: session.clientUnread && !clientVisible,
      render: () => pane(<ClientChat session={session} send={sendClient} />),
    },
    {
      id: "assistant",
      label: "Assistant",
      render: () => pane(<AssistantChat session={session} ask={askAssistant} />),
    },
    {
      id: "plan",
      label: "Plan",
      render: () =>
        pane(
          <DeliverableEditor
            sessionId={session.id}
            name="plan"
            label="Plan"
            hint={PLAN_HINT}
            placeholder={PLAN_PLACEHOLDER}
            serverText={session.deliverables.plan.text}
            serverRevision={session.deliverables.plan.revision}
            editable={a.plan === "use"}
            tabId={tabId}
            serverNow={serverNow}
            deadline={session.part1.deadline}
            onConflict={onConflict}
            checks={(text) => <PlanChecks text={text} />}
          />
        ),
    },
    {
      id: "note",
      label: "Note to client",
      render: () =>
        pane(
          <DeliverableEditor
            sessionId={session.id}
            name="note"
            label="Note to client"
            hint={NOTE_HINT}
            placeholder={`Hi ${session.scenario.persona.name.split(" ")[0]},`}
            serverText={session.deliverables.note.text}
            serverRevision={session.deliverables.note.revision}
            editable={a.note === "use"}
            tabId={tabId}
            serverNow={serverNow}
            deadline={session.part1.deadline}
            onConflict={onConflict}
            checks={(text) => <NoteChecks text={text} />}
          />
        ),
    },
  ];

  return (
    <div className="flex h-[calc(100vh-65px)] animate-fade-in flex-col">
      <TabWorkspace
        tabs={tabs}
        storageKey={`fde-sim:tabs:${session.id}:part1`}
        defaultOpen={["files", "client"]}
        onOpenChange={(open) => setClientVisible(open.includes("client"))}
      />
    </div>
  );
}
