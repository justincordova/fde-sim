"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Tabs } from "@/components/ui/tabs";
import { PLAN_PLACEHOLDER } from "@/lib/sessions/deliverable-checks";
import type { PublicSession } from "@/lib/sessions/view";
import { AssistantChat } from "./assistant-chat";
import { ClientChat } from "./client-chat";
import { NoteChecks, PlanChecks } from "./deliverable-checks";
import { DeliverableEditor } from "./deliverable-editor";
import { Materials } from "./materials";

type ToolTab = "client" | "assistant" | "plan" | "note";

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
  const [tab, setTab] = useState<ToolTab>("client");
  const unread = session.clientUnread && tab !== "client";
  const tabs: Array<{ id: ToolTab; label: ReactNode }> = [
    {
      id: "client",
      label: (
        <span className="inline-flex items-center gap-1.5">
          {session.scenario.persona.name}
          {unread && (
            <>
              <span aria-hidden="true" className="size-1.5 rounded-full bg-flag" />
              <span className="sr-only">, new message</span>
            </>
          )}
        </span>
      ),
    },
    { id: "assistant", label: "Data assistant" },
    { id: "plan", label: "Plan" },
    { id: "note", label: "Note to client" },
  ];

  // Seeing the client chat with an unprompted message in it marks it read.
  const marking = useRef(false);
  useEffect(() => {
    if (tab !== "client" || !session.clientUnread || marking.current) return;
    marking.current = true;
    void markClientRead().finally(() => {
      marking.current = false;
    });
  }, [tab, session.clientUnread, markClientRead]);

  return (
    <div className="mx-auto grid h-[calc(100vh-65px)] max-w-[1600px] animate-fade-in grid-cols-[minmax(0,44fr)_minmax(0,56fr)] gap-6 px-6 pt-5 pb-4">
      <Materials sessionId={session.id} scenario={session.scenario} />

      <section aria-label="Your work" className="flex min-h-0 flex-col">
        <Guide session={session} />

        <Tabs
          label="Tools"
          items={tabs}
          value={tab}
          onChange={setTab}
          className="flex-1 rounded-xl border border-rule bg-sheet shadow-card [&>[role=tablist]]:px-3"
        >
          <div className="h-full px-4 pt-4 pb-4">
            {tab === "client" && <ClientChat session={session} send={sendClient} />}
            {tab === "assistant" && <AssistantChat session={session} ask={askAssistant} />}
            {tab === "plan" && (
              <DeliverableEditor
                key="plan"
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
            )}
            {tab === "note" && (
              <DeliverableEditor
                key="note"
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
            )}
          </div>
        </Tabs>
      </section>
    </div>
  );
}
