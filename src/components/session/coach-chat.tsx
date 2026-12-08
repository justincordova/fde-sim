"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { PublicCoachMessage, PublicSession } from "@/lib/sessions/view";
import { Composer, LateTag, MessageList } from "./chat";

type Part = { kind: "text"; text: string } | { kind: "code"; code: string };

export function splitFences(text: string): Part[] {
  const parts: Part[] = [];
  const fence = /```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g;
  let last = 0;
  for (let m = fence.exec(text); m !== null; m = fence.exec(text)) {
    if (m.index > last) parts.push({ kind: "text", text: text.slice(last, m.index) });
    parts.push({ kind: "code", code: m[1] ?? "" });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

function CoachMessage({
  message,
  canInsert,
  onInsert,
}: {
  message: PublicCoachMessage;
  canInsert: boolean;
  onInsert: (code: string, mode: "insert" | "replace", at: string) => void;
}) {
  if (message.role === "user") {
    return (
      <div className="mb-4 flex justify-end">
        <p className="max-w-[88%] rounded-lg bg-ledger-soft px-3.5 py-2.5 text-[14px] whitespace-pre-wrap">
          {message.text}
        </p>
      </div>
    );
  }
  if (message.role === "error") {
    return (
      <p className="mb-4 rounded-lg bg-stop-soft px-3.5 py-2.5 text-[14px] text-stop">
        {message.text}
      </p>
    );
  }
  return (
    <div className="mb-5">
      <span className="mb-1 block text-[12px] text-ink-faint">
        Coach
        {message.late && <LateTag />}
      </span>
      <div className="grid gap-2 text-[14px] leading-relaxed">
        {splitFences(message.text).map((part, i) =>
          part.kind === "text" ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts are a fixed split of immutable text
            <p key={i} className="whitespace-pre-wrap">
              {part.text.trim()}
            </p>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts are a fixed split of immutable text
            <div key={i} className="overflow-hidden rounded-md border border-rule">
              <pre className="max-h-80 overflow-auto bg-ink px-3 py-2 font-mono text-[12.5px] leading-snug text-paper">
                {part.code}
              </pre>
              {canInsert && (
                <div className="flex gap-1 border-t border-rule bg-sheet px-2 py-1.5">
                  <Button variant="quiet" onClick={() => onInsert(part.code, "insert", message.at)}>
                    Insert at cursor
                  </Button>
                  <Button
                    variant="quiet"
                    onClick={() => onInsert(part.code, "replace", message.at)}
                  >
                    Replace editor
                  </Button>
                </div>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
}

export function CoachChat({
  session,
  currentCode,
  send,
  onInsert,
}: {
  session: PublicSession;
  currentCode: () => string;
  send: (message: string, mainPy: string) => Promise<void>;
  onInsert: (code: string, mode: "insert" | "replace", at: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canUse = session.access.coach === "use";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <MessageList
        count={session.coach.length}
        empty="The coach sees the brief, your plan, the file schemas, your current main.py and your last run. It doesn't see your Part 1 chats."
      >
        {session.coach.map((m) => (
          <CoachMessage
            key={`${m.at}-${m.role}`}
            message={m}
            canInsert={session.access.editor === "use"}
            onInsert={onInsert}
          />
        ))}
        {pending && <p className="text-[13px] text-ink-faint">The coach is replying…</p>}
      </MessageList>
      {error && (
        <p role="alert" className="mb-2 text-[13px] text-stop">
          {error}
        </p>
      )}
      {canUse && (
        <Composer
          placeholder="Ask the coach"
          disabled={!canUse}
          pending={pending}
          onSend={async (text) => {
            setPending(true);
            setError(null);
            try {
              await send(text, currentCode());
              return true;
            } catch (err) {
              setError((err as Error).message);
              return false;
            } finally {
              setPending(false);
            }
          }}
        />
      )}
    </div>
  );
}
