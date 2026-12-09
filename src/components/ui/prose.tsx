import { type Inline, parseBlocks } from "@/lib/ui/light-markdown";
import { cn } from "@/utils/cn";

function Inlines({ parts }: { parts: Inline[] }) {
  return parts.map((part, i) =>
    part.kind === "bold" ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts are a fixed parse of immutable text
      <strong key={i} className="font-semibold">
        {part.text}
      </strong>
    ) : part.kind === "code" ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts are a fixed parse of immutable text
      <code key={i} className="rounded bg-paper px-1 py-px font-mono text-[0.9em] break-words">
        {part.text}
      </code>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts are a fixed parse of immutable text
      <span key={i}>{part.text}</span>
    )
  );
}

/** AI prose with light Markdown (lists, bold, inline code), rendered without any raw HTML. */
export function Prose({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn("grid gap-2 break-words", className)}>
      {parseBlocks(text).map((block, i) => {
        if (block.kind === "heading") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: blocks are a fixed parse of immutable text
            <p key={i} className="font-semibold">
              <Inlines parts={block.text} />
            </p>
          );
        }
        if (block.kind === "list") {
          const List = block.ordered ? "ol" : "ul";
          return (
            <List
              // biome-ignore lint/suspicious/noArrayIndexKey: blocks are a fixed parse of immutable text
              key={i}
              className={cn(
                "grid gap-1 pl-5",
                block.ordered ? "list-decimal" : "list-disc marker:text-ink-faint"
              )}
            >
              {block.items.map((item, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: items are a fixed parse of immutable text
                <li key={j}>
                  <Inlines parts={item} />
                </li>
              ))}
            </List>
          );
        }
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks are a fixed parse of immutable text
          <p key={i}>
            {block.lines.map((line, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines are a fixed parse of immutable text
              <span key={j}>
                {j > 0 && <br />}
                <Inlines parts={line} />
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
