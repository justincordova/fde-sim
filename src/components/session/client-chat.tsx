"use client";

import { MessageSquareDot } from "lucide-react";
import { Fragment } from "react";
import type { PublicSession } from "@/lib/sessions/view";
import { cn } from "@/utils/cn";
import { Bubble, ChatError, Composer, MessageList, Replying, usePendingSend } from "./chat";

export function ClientChat({
  session,
  send,
}: {
  session: PublicSession;
  send: (message: string) => Promise<void>;
}) {
  const { pending, error, onSend } = usePendingSend(send);
  const persona = session.scenario.persona;
  const firstName = persona.name.split(" ")[0];
  const canUse = session.access.client === "use";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <MessageList
        count={session.client.length}
        pending={pending !== null}
        empty={`Ask ${firstName} what you need to know. They only share details you ask about.`}
      >
        {(isNew) => (
          <>
            {session.client.map((m, i) => (
              <Fragment key={`${m.at}-${m.role}`}>
                {m.unprompted && (
                  <p
                    className={cn(
                      "mb-2 flex items-center gap-2 rounded-md border border-flag/30 bg-flag-soft px-3 py-2 text-[13px] font-medium text-ink",
                      isNew(i) && "animate-rise-in"
                    )}
                  >
                    <MessageSquareDot className="size-4 text-flag" strokeWidth={2} />
                    New message from the client
                  </p>
                )}
                <Bubble
                  from={m.role === "user" ? "user" : m.role === "error" ? "error" : "other"}
                  who={
                    m.role === "user"
                      ? "You"
                      : m.role === "error"
                        ? "Couldn't get a reply"
                        : persona.name
                  }
                  late={m.late}
                  avatar={m.role === "client" ? persona.name : undefined}
                  // Your own messages were already shown while sending; only replies arrive.
                  animate={m.role !== "user" && isNew(i)}
                >
                  {m.text}
                </Bubble>
              </Fragment>
            ))}
            {pending !== null && (
              <>
                <Bubble from="user" who="You" sending>
                  {pending}
                </Bubble>
                <Replying
                  who={persona.name}
                  avatar={persona.name}
                  text={`${firstName} is replying…`}
                />
              </>
            )}
          </>
        )}
      </MessageList>
      <ChatError error={error} />
      {canUse && (
        <Composer
          placeholder={`Message ${firstName}`}
          disabled={!canUse}
          pending={pending !== null}
          onSend={onSend}
        />
      )}
    </div>
  );
}
