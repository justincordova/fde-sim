import { describe, expect, it } from "vitest";
import { parseBlocks, parseInline } from "@/lib/ui/light-markdown";

describe("light markdown", () => {
  it("reads bold and inline code, and leaves everything else as text", () => {
    expect(parseInline("Group on `vendor_id` **and** the <b>number</b>")).toEqual([
      { kind: "text", text: "Group on " },
      { kind: "code", text: "vendor_id" },
      { kind: "text", text: " " },
      { kind: "bold", text: "and" },
      { kind: "text", text: " the <b>number</b>" },
    ]);
    expect(parseInline("a * b ** c")).toEqual([{ kind: "text", text: "a * b ** c" }]);
  });

  it("splits paragraphs, lists and headings", () => {
    const blocks = parseBlocks(
      "## Plan\nFirst line\nsecond line\n\n- one\n- two\n  continued\n1. first\n2) second\nAfter"
    );
    expect(blocks.map((b) => b.kind)).toEqual([
      "heading",
      "paragraph",
      "list",
      "list",
      "paragraph",
    ]);
    expect(blocks[1]).toMatchObject({
      kind: "paragraph",
      lines: [[{ text: "First line" }], [{ text: "second line" }]],
    });
    expect(blocks[2]).toMatchObject({
      kind: "list",
      ordered: false,
      items: [[{ text: "one" }], [{ text: "two" }, { text: " continued" }]],
    });
    expect(blocks[3]).toMatchObject({ kind: "list", ordered: true });
  });

  it("returns nothing for blank text", () => {
    expect(parseBlocks("\n  \n")).toEqual([]);
  });
});
