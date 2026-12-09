/**
 * The small slice of Markdown the AI roles actually write in prose: paragraphs, bullet and
 * numbered lists, headings, **bold** and `code`. Parsed into plain data and rendered as React
 * elements, so model text can never inject HTML. Code fences are split out before this runs.
 */

export type Inline = { kind: "text" | "bold" | "code"; text: string };
export type Block =
  | { kind: "paragraph"; lines: Inline[][] }
  | { kind: "list"; ordered: boolean; items: Inline[][] }
  | { kind: "heading"; text: Inline[] };

const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;
const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^#{1,6}\s+(.*)$/;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ kind: "text", text: text.slice(last, index) });
    const token = match[0];
    out.push(
      token.startsWith("**")
        ? { kind: "bold", text: token.slice(2, -2) }
        : { kind: "code", text: token.slice(1, -1) }
    );
    last = index + token.length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: Inline[][] | null = null;
  let list: { ordered: boolean; items: Inline[][] } | null = null;
  const close = () => {
    if (paragraph) blocks.push({ kind: "paragraph", lines: paragraph });
    if (list) blocks.push({ kind: "list", ...list });
    paragraph = null;
    list = null;
  };
  for (const line of text.split("\n")) {
    if (line.trim() === "") {
      close();
      continue;
    }
    const heading = line.match(HEADING);
    const bullet = line.match(BULLET);
    const numbered = bullet ? null : line.match(NUMBERED);
    if (heading) {
      close();
      blocks.push({ kind: "heading", text: parseInline(heading[1] ?? "") });
    } else if (bullet || numbered) {
      const ordered = numbered !== null;
      if (!list || list.ordered !== ordered) {
        close();
        list = { ordered, items: [] };
      }
      list.items.push(parseInline((bullet ?? numbered)?.[1] ?? ""));
    } else if (list && /^\s{2,}\S/.test(line)) {
      // An indented continuation of the last list item.
      list.items[list.items.length - 1]?.push({ kind: "text", text: ` ${line.trim()}` });
    } else {
      if (list) close();
      paragraph ??= [];
      paragraph.push(parseInline(line));
    }
  }
  close();
  return blocks;
}
