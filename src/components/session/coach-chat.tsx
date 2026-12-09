"use client";

import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Prose } from "@/components/ui/prose";
import type { PublicCoachMessage, PublicSession } from "@/lib/sessions/view";
import { cn } from "@/utils/cn";
import { ChatError, Composer, LateTag, MessageList, Replying, usePendingSend } from "./chat";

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

function UserMessage({ text, sending = false }: { text: string; sending?: boolean }) {
  return (
    <div className="mb-4 flex justify-end">
      <p
        className={cn(
          "max-w-[88%] rounded-lg bg-ledger-soft px-3.5 py-2.5 text-[14px] break-words whitespace-pre-wrap",
          sending && "opacity-70"
        )}
      >
        {text}
      </p>
    </div>
  );
}

function CoachMessage({
  message,
  canInsert,
  onInsert,
  animate,
}: {
  message: PublicCoachMessage;
  canInsert: boolean;
  onInsert: (code: string, mode: "insert" | "replace", at: string) => void;
  animate: boolean;
}) {
  if (message.role === "user") return <UserMessage text={message.text} />;
  if (message.role === "error") {
    return (
      <p
        className={cn(
          "mb-4 rounded-lg bg-stop-soft px-3.5 py-2.5 text-[14px] text-stop",
          animate && "animate-rise-in"
        )}
      >
        {message.text}
      </p>
    );
  }
  return (
    <div className={cn("mb-5", animate && "animate-rise-in")}>
      <span className="mb-1 block text-[12px] text-ink-faint">
        Coach
        {message.late && <LateTag />}
      </span>
      <div className="grid gap-2 text-[14px] leading-relaxed">
        {splitFences(message.text).map((part, i) =>
          part.kind === "text" ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts are a fixed split of immutable text
            <Prose key={i} text={part.text.trim()} />
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts are a fixed split of immutable text
            <div key={i} className="overflow-hidden rounded-md border border-rule">
              <pre className="max-h-80 overflow-auto bg-code px-3 py-2 font-mono text-[12.5px] leading-snug text-code-ink">
                {part.code}
              </pre>
              {canInsert && (
                <div className="flex items-center gap-1 border-t border-rule bg-sheet px-2 py-1.5">
                  <Button variant="quiet" onClick={() => onInsert(part.code, "insert", message.at)}>
                    Insert at cursor
                  </Button>
                  <Button
                    variant="quiet"
                    onClick={() => onInsert(part.code, "replace", message.at)}
                  >
                    Replace editor
                  </Button>
                  <CopyButton text={part.code} what="Code copied" className="ml-auto" />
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
  send: (message: string, serverPy: string) => Promise<void>;
  onInsert: (code: string, mode: "insert" | "replace", at: string) => void;
}) {
  const { pending, error, onSend } = usePendingSend((text) => send(text, currentCode()));
  const canUse = session.access.coach === "use";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <MessageList
        count={session.coach.length}
        pending={pending !== null}
        empty="The coach sees the brief, your plan, the file schemas, the tool spec, your current server.py and your last sample test run. It doesn't see your Part 1 chats."
      >
        {(isNew) => (
          <>
            {session.coach.map((m, i) => (
              <CoachMessage
                key={`${m.at}-${m.role}`}
                message={m}
                canInsert={session.access.editor === "use"}
                onInsert={onInsert}
                animate={m.role !== "user" && isNew(i)}
              />
            ))}
            {pending !== null && (
              <>
                <UserMessage text={pending} sending />
                <Replying who="Coach" text="The coach is replying…" />
              </>
            )}
          </>
        )}
      </MessageList>
      <ChatError error={error} />
      {canUse && (
        <Composer
          placeholder="Ask the coach"
          disabled={!canUse}
          pending={pending !== null}
          onSend={onSend}
        />
      )}
    </div>
  );
}
