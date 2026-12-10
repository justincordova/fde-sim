import "server-only";
import { neutralizeFenceTags } from "@/lib/security/markup";
import type { ChatMessage } from "./types";

/**
 * Renders a stateless conversation for CLI stdin. Each call carries the full history,
 * so the CLIs never need a session.
 */
export function renderConversation(messages: ChatMessage[]): string {
  const body = messages
    .map((m) => `<message role="${m.role}">\n${neutralizeFenceTags(m.content)}\n</message>`)
    .join("\n");
  return `<conversation>\n${body}\n</conversation>\n\nWrite the next assistant message in this conversation, following your instructions.`;
}
