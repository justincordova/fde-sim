import { describe, expect, it } from "vitest";
import { cellsMatch, compareCsvValues, isBlank, parseCsv } from "@/lib/csv";

describe("parseCsv", () => {
  it("keeps values exactly as written, like read_csv(dtype=str, keep_default_na=False)", () => {
    const parsed = parseCsv('id,amount,note\n007,"1,234.50",N/A\n008,,null\n');
    expect(parsed.header).toEqual(["id", "amount", "note"]);
    expect(parsed.rows).toEqual([
      ["007", "1,234.50", "N/A"],
      ["008", "", "null"],
    ]);
  });

  it("handles quotes, embedded newlines, CRLF, a BOM and blank lines", () => {
    const parsed = parseCsv('\ufeffa,b\r\n"say ""hi""","line1\nline2"\r\n\r\nx,y');
    expect(parsed.rows).toEqual([
      ['say "hi"', "line1\nline2"],
      ["x", "y"],
    ]);
  });

  it("treats whitespace-only values as blank", () => {
    expect(isBlank("   ")).toBe(true);
    expect(isBlank(" 0 ")).toBe(false);
  });
});

describe("strict-mode cell comparison", () => {
  it("allows one unit in the last decimal place for decimals only", () => {
    expect(cellsMatch("12.34", "12.35")).toBe(true);
    expect(cellsMatch("12.34", "12.36")).toBe(false);
    expect(cellsMatch("0.5", "0.6")).toBe(true);
  });

  it("requires integers, IDs and text to match exactly", () => {
    expect(cellsMatch("10045", "10046")).toBe(false);
    expect(cellsMatch("V1001", "V1002")).toBe(false);
    expect(cellsMatch("$1.00", "$1.01")).toBe(false);
  });

  it("compares files value by value, not byte by byte", () => {
    expect(compareCsvValues('a,b\n1,"x"\n', "a,b\r\n1,x\r\n", "f.csv")).toEqual([]);
    expect(compareCsvValues("a\n1\n", "a\n2\n", "f.csv")).toEqual(['f.csv row 2, a: "1" vs "2"']);
    expect(compareCsvValues("a\n1\n", "b\n1\n", "f.csv")[0]).toContain("columns differ");
  });
});
