import { describe, expect, it } from "vitest";
import { compareOutput } from "@/lib/grading/output-compare";
import type { OutputContract } from "@/lib/scenarios/schema";

const rowSet: OutputContract = {
  mode: "row-set",
  description: "flagged invoices",
  keyColumns: [{ name: "invoice_id", meaning: "id", type: "string" }],
  groupColumn: null,
  valueColumns: [{ name: "amount", meaning: "amount", type: "number", tolerance: 0.01 }],
};

const group: OutputContract = {
  mode: "group",
  description: "duplicate sets",
  keyColumns: [{ name: "payment_id", meaning: "id", type: "string" }],
  groupColumn: { name: "duplicate_group", meaning: "label" },
  valueColumns: [],
};

describe("row-set comparison", () => {
  const expected = "invoice_id,amount\nA1,10.00\nA2,20.00\nA3,30.00\nA4,40.00\n";

  it("scores precision, recall and F1 on matched rows", () => {
    const result = compareOutput(
      expected,
      "invoice_id,amount\nA1,10.00\nA2,20.00\nB9,5.00\n",
      rowSet
    );
    expect(result.scores.precision).toBeCloseTo(2 / 3);
    expect(result.scores.recall).toBeCloseTo(0.5);
    expect(result.missing).toEqual(["a3", "a4"]);
    expect(result.extra).toEqual(["b9"]);
  });

  it("ignores column order, header case and whitespace, and key case", () => {
    const result = compareOutput(
      expected,
      " AMOUNT ,Invoice_ID\n10,a1\n20.004,A2\n30,a3\n40,A4\n",
      rowSet
    );
    expect(result.scores.f1).toBe(1);
  });

  it("doesn't count right keys with wrong values, but reports key-only accuracy", () => {
    const result = compareOutput(
      expected,
      "invoice_id,amount\nA1,10.00\nA2,99.00\nA3,30.00\nA4,40.00\n",
      rowSet
    );
    expect(result.scores.recall).toBe(0.75);
    expect(result.keyOnly.f1).toBe(1);
    expect(result.valueMismatches).toEqual([
      { key: "a2", column: "amount", expected: "20.00", actual: "99.00" },
    ]);
  });

  it("reports a missing column instead of throwing", () => {
    const result = compareOutput(expected, "id\nA1\n", rowSet);
    expect(result.error).toContain("invoice_id");
    expect(result.scores.f1).toBe(0);
  });

  it("normalizes numeric keys when the contract says so", () => {
    const numeric: OutputContract = {
      ...rowSet,
      keyColumns: [{ name: "n", meaning: "n", type: "number" }],
      valueColumns: [],
    };
    expect(compareOutput("n\n7\n12\n", "n\n7.0\n0012\n", numeric).scores.f1).toBe(1);
  });
});

describe("group comparison", () => {
  const expected = "payment_id,duplicate_group\nP1,D1\nP2,D1\nP3,D2\nP4,D2\nP5,D2\n";

  it("ignores the group labels the user chose", () => {
    expect(
      compareOutput(expected, "payment_id,duplicate_group\nP1,x\nP2,x\nP3,y\nP4,y\nP5,y\n", group)
        .scores.f1
    ).toBe(1);
  });

  it("ignores size-1 groups on both sides", () => {
    const withSingles = "payment_id,duplicate_group\nP1,a\nP2,a\nP3,b\nP4,b\nP5,b\nP9,c\nP8,\n";
    expect(compareOutput(expected, withSingles, group).scores.f1).toBe(1);
  });

  it("only credits exact groups, and reports which keys were grouped correctly", () => {
    const result = compareOutput(
      expected,
      "payment_id,duplicate_group\nP1,a\nP2,a\nP3,b\nP4,b\n",
      group
    );
    expect(result.scores.precision).toBe(0.5);
    expect(result.scores.recall).toBe(0.5);
    expect(result.correctlyGroupedKeys).toBe(2);
  });

  it("doesn't reward lumping everything into one group", () => {
    const result = compareOutput(
      expected,
      "payment_id,duplicate_group\nP1,a\nP2,a\nP3,a\nP4,a\nP5,a\n",
      group
    );
    expect(result.scores.f1).toBe(0);
  });
});
