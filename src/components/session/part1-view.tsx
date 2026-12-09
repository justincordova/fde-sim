"use client";

import { useEffect, useState } from "react";
import { Tabs } from "@/components/ui/tabs";
import type { PublicSession } from "@/lib/sessions/view";
import { AssistantChat } from "./assistant-chat";
import { ClientChat } from "./client-chat";
import { DeliverableEditor } from "./deliverable-editor";
import { Materials } from "./materials";
import { STEP_LABELS } from "./session-header";

type ToolTab = "client" | "assistant" | "plan" | "note";

const STEP_KEYS = ["read", "ask", "count", "plan", "note"] as const;

export const PLAN_HINT = "The build spec you'll carry into Part 2.";
export const PLAN_PLACEHOLDER =
  "Goal:\nInputs (files and fields):\nRules (exactly as the client confirmed):\nSteps:\nOutput:\nChecks:\nAssumptions and open questions:";
export const NOTE_HINT =
  "Plain language for the client: what you found, with numbers, and what's next.";

export interface WorkspaceProps {
  session: PublicSession;
  tabId: string;
  serverNow: () => number;
  onConflict: () => void;
  sendClient: (message: string) => Promise<void>;
  askAssistant: (question: string) => Promise<void>;
}

export function Part1View({
  session,
  tabId,
  serverNow,
  onConflict,
  sendClient,
  askAssistant,
}: WorkspaceProps) {
  const a = session.access;
  const tabs: Array<{ id: ToolTab; label: string; visible: boolean }> = [
    { id: "client", label: session.scenario.persona.name, visible: a.client !== "none" },
    { id: "assistant", label: "Data assistant", visible: a.assistant !== "none" },
    { id: "plan", label: "Plan", visible: a.plan !== "none" },
    { id: "note", label: "Note to client", visible: a.note !== "none" },
  ];
  const visible = tabs.filter((t) => t.visible);
  const newest: ToolTab | null =
    (["note", "plan", "assistant", "client"] as const)[
      [a.note, a.plan, a.assistant, a.client].findIndex((x) => x !== "none")
    ] ?? null;
  const [tab, setTab] = useState<ToolTab | null>(newest);

  // Open the newest tool when a step unlocks it.
  useEffect(() => {
    setTab(newest);
  }, [newest]);

  const stepKey = STEP_KEYS[session.step - 1] ?? "read";
  const current = visible.find((t) => t.id === tab) ? tab : (visible[0]?.id ?? null);

  return (
    <div className="mx-auto grid h-[calc(100vh-65px)] max-w-[1600px] animate-fade-in grid-cols-[minmax(0,44fr)_minmax(0,56fr)] gap-6 px-6 pt-5 pb-4">
      <Materials sessionId={session.id} scenario={session.scenario} />

      <section aria-label="Your work" className="flex min-h-0 flex-col">
        <div
          key={session.step}
          className="relative mb-4 animate-rise-in overflow-hidden rounded-xl border border-rule bg-sheet py-3 pr-4 pl-5 shadow-card before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-ledger"
        >
          <p className="text-[12px] text-ink-faint">
            Step {session.step} of 5: {STEP_LABELS[session.step - 1]}
          </p>
          <p className="mt-0.5 text-[15px] leading-relaxed">{session.scenario.steps[stepKey]}</p>
        </div>

        {visible.length === 0 ? (
          <p className="text-[14px] leading-relaxed text-ink-muted">
            Read the brief and skim the files on the left. Your tools unlock step by step: the
            client in Ask, the data assistant in Count. Move on with Next step when you're ready.
          </p>
        ) : (
          <Tabs
            label="Tools"
            items={visible.map((t) => ({ id: t.id, label: t.label }))}
            value={current}
            onChange={setTab}
            className="flex-1 rounded-xl border border-rule bg-sheet shadow-card [&>[role=tablist]]:px-3"
          >
            <div className="h-full px-4 pt-4 pb-4">
              {current === "client" && <ClientChat session={session} send={sendClient} />}
              {current === "assistant" && <AssistantChat session={session} ask={askAssistant} />}
              {current === "plan" && (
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
                />
              )}
              {current === "note" && (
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
                />
              )}
            </div>
          </Tabs>
        )}
      </section>
    </div>
  );
}
