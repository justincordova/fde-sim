import "server-only";
import type { ChatMessage } from "./types";

function escapeTags(text: string): string {
  return text
    .replaceAll("</message>", "<\\/message>")
    .replaceAll("</conversation>", "<\\/conversation>");
}

/**
 * Renders a stateless conversation for CLI stdin. Each call carries the full history,
 * so the CLIs never need a session.
 */
export function renderConversation(messages: ChatMessage[]): string {
  const body = messages
    .map((m) => `<message role="${m.role}">\n${escapeTags(m.content)}\n</message>`)
    .join("\n");
  return `<conversation>\n${body}\n</conversation>\n\nWrite the next assistant message in this conversation, following your instructions.`;
}
