import { describe, expect, it } from "vitest";
import {
  applyAssistantRulings,
  type ClaimContext,
  checkClaims,
  claimForm,
  countedWrongNoteClaims,
  extractNumbers,
  lastNonzeroPlace,
  type NumberClaim,
  valueMatches,
} from "@/lib/grading/numbers";

const facts: ClaimContext["facts"] = [
  { name: "invoice_rows", value: 4812, unit: "count", tolerance: 0 },
  { name: "duplicate_payment_count", value: 14, unit: "count", tolerance: 0 },
  { name: "rows_in_duplicate_groups", value: 58, unit: "count", tolerance: 0 },
  { name: "duplicate_amount_usd", value: 4187330.12, unit: "usd", tolerance: 0.01 },
  { name: "void_share", value: 0.124, unit: "ratio", tolerance: 0.0005 },
];

const claim = (
  overrides: Partial<NumberClaim> & { quote: string; value: number }
): NumberClaim => ({
  source: "note",
  unit: "count",
  precision: "exact",
  factId: null,
  ...overrides,
});

function ctx(note: string, extra: Partial<ClaimContext> = {}): ClaimContext {
  return { facts, clientNumbers: [], assistantResults: [], note, plan: "", ...extra };
}

describe("valueMatches", () => {
  const exact = { decimals: 0, estimate: false };
  const estimate = { decimals: 0, estimate: true };

  it("rounds at the claim's last nonzero digit only when the user signals an estimate", () => {
    expect(valueMatches(4800, 4812, estimate, 0)).toBe(true);
    expect(valueMatches(4800, 4812, exact, 0)).toBe(false);
    expect(valueMatches(4_200_000, 4_187_330, estimate, 0)).toBe(true);
    expect(valueMatches(5000, 4812, estimate, 0)).toBe(true);
    expect(valueMatches(4900, 4812, estimate, 0)).toBe(false);
  });

  it("lets a bare number drop decimals but not whole-number digits", () => {
    expect(valueMatches(4_187_330, 4_187_330.12, exact, 0)).toBe(true);
    expect(valueMatches(12, 12.4, exact, 0)).toBe(true);
    expect(valueMatches(12.4, 12.43, { decimals: 1, estimate: false }, 0)).toBe(true);
    expect(valueMatches(10, 14, exact, 0)).toBe(false);
    expect(valueMatches(5000, 4812, exact, 0)).toBe(false);
  });

  it("accepts either rounding of a value that sits exactly halfway", () => {
    expect(valueMatches(12, 12.5, exact, 0)).toBe(true);
    expect(valueMatches(13, 12.5, exact, 0)).toBe(true);
    expect(valueMatches(1.01, 1.005, { decimals: 2, estimate: false }, 0)).toBe(true);
    expect(valueMatches(11, 12.5, exact, 0)).toBe(false);
  });

  it("accepts anything within the fact's tolerance, ignoring sign", () => {
    expect(valueMatches(2122.92, -2122.92, { decimals: 2, estimate: false }, 0.01)).toBe(true);
    expect(valueMatches(100.5, 100, { decimals: 1, estimate: false }, 1)).toBe(true);
  });

  it("finds the last nonzero digit's place", () => {
    expect(lastNonzeroPlace(4800)).toBe(100);
    expect(lastNonzeroPlace(4_200_000)).toBe(100_000);
    expect(lastNonzeroPlace(39)).toBe(1);
    expect(lastNonzeroPlace(0.25)).toBeCloseTo(0.01);
  });
});

describe("extractNumbers and claimForm", () => {
  it("applies magnitude suffixes and counts written decimals", () => {
    const tokens = extractNumbers("about $4.2M across 4,812 invoices, 12.40%");
    expect(
      tokens.map(({ value, decimals, magnitude }) => ({ value, decimals, magnitude }))
    ).toEqual([
      { value: 4_200_000, decimals: 1, magnitude: true },
      { value: 4812, decimals: 0, magnitude: false },
      { value: 12.4, decimals: 2, magnitude: false },
    ]);
  });

  it("ignores dates, IDs and ordinals", () => {
    const values = (text: string) => extractNumbers(text).map((t) => t.value);
    expect(values("paid on 2026-07-01 and 07/15/2026")).toEqual([]);
    expect(values("Q3 spend for L8 staff and vendor E2043")).toEqual([]);
    expect(values("the 3rd run found 12 issues")).toEqual([12]);
    expect(values("at 10:30 we found 37 groups.")).toEqual([37]);
    expect(values("down -2,122.92 net")).toEqual([-2122.92]);
    expect(values("a -5 swing, then -5")).toEqual([-5, -5]);
  });

  it("reads both ends of a range, marked with the range", () => {
    const ranges = (text: string) => extractNumbers(text).map((t) => [t.value, t.range]);
    const r = { low: 30, high: 40 };
    for (const text of ["30-40", "30–40", "30 – 40", "30—40", "30 to 40"]) {
      expect(ranges(`We expect ${text} duplicate vendors`)).toEqual([
        [30, r],
        [40, r],
      ]);
    }
    expect(ranges("$1.2k-$1.5k")).toEqual([
      [1200, { low: 1200, high: 1500 }],
      [1500, { low: 1200, high: 1500 }],
    ]);
    expect(ranges("10%-15%")).toEqual([
      [10, { low: 10, high: 15 }],
      [15, { low: 10, high: 15 }],
    ]);
    expect(ranges("37 groups")).toEqual([[37, null]]);
  });

  it("only groups digits by whole thousands", () => {
    const values = (text: string) => extractNumbers(text).map((t) => t.value);
    expect(values("steps 1,2,3")).toEqual([1, 2, 3]);
    expect(values("4,80 rows")).toEqual([4, 80]);
    expect(values("$1,234.50 and 4,812,000")).toEqual([1234.5, 4_812_000]);
  });

  it("takes an estimate signal only from the claimed number itself", () => {
    const quote = "10 duplicate payments (~$4.2M)";
    expect(claimForm(claim({ quote, value: 10 })).estimate).toBe(false);
    expect(claimForm(claim({ quote, value: 4.2e6, unit: "usd" })).estimate).toBe(true);
    // The model saying "approximate" doesn't loosen a bare number.
    expect(
      claimForm(claim({ quote: "4,800 invoices", value: 4800, precision: "approximate" })).estimate
    ).toBe(false);
  });

  it("detects estimate signals right before the number", () => {
    expect(claimForm(claim({ quote: "roughly 4,800 invoices", value: 4800 })).estimate).toBe(true);
    expect(claimForm(claim({ quote: "~4,800 invoices", value: 4800 })).estimate).toBe(true);
    expect(
      claimForm(claim({ quote: "$4.2M in duplicates", value: 4.2e6, unit: "usd" })).estimate
    ).toBe(true);
    expect(claimForm(claim({ quote: "4,800 invoices", value: 4800 })).estimate).toBe(false);
    expect(claimForm(claim({ quote: "$84,668.50", value: 84668.5, unit: "usd" })).decimals).toBe(2);
  });
});

describe("checkClaims", () => {
  it("marks a number matching its mapped fact correct", () => {
    const note = "We reviewed about 4,800 invoices.";
    const [c] = checkClaims(
      [claim({ quote: "about 4,800 invoices", value: 4800, factId: "invoice_rows" })],
      ctx(note)
    );
    expect(c).toMatchObject({ status: "correct", matchedFact: "invoice_rows", counts: false });
  });

  it("treats a match with another fact as a wrong mapping, not a wrong number", () => {
    const note = "58 payments are in duplicate groups.";
    const [c] = checkClaims(
      [claim({ quote: "58 payments", value: 58, factId: "duplicate_payment_count" })],
      ctx(note)
    );
    expect(c).toMatchObject({ status: "correct", matchedFact: "rows_in_duplicate_groups" });
  });

  it("converts between percent and ratio facts", () => {
    const note = "12% of payments were voided.";
    const [c] = checkClaims(
      [claim({ quote: "12% of payments", value: 12, unit: "percent", factId: "void_share" })],
      ctx(note)
    );
    expect(c?.status).toBe("correct");
  });

  it("never marks a client-sourced number wrong", () => {
    const note = "You mentioned 1,200 invoices a month.";
    const [c] = checkClaims(
      [claim({ quote: "1,200 invoices a month", value: 1200, factId: "invoice_rows" })],
      ctx(note, { clientNumbers: [1200] })
    );
    expect(c).toMatchObject({ status: "client-sourced", counts: false });
  });

  it("marks a clearly wrong note number, which counts toward the cap", () => {
    const note = "We found 10 duplicate payments.";
    const claims = checkClaims(
      [claim({ quote: "10 duplicate payments", value: 10, factId: "duplicate_payment_count" })],
      ctx(note)
    );
    expect(claims[0]).toMatchObject({ status: "wrong", counts: true, expected: 14 });
    expect(countedWrongNoteClaims(claims)).toBe(1);
  });

  describe("ranges", () => {
    const rangeFacts: ClaimContext["facts"] = [
      { name: "duplicate_vendors", value: 35, unit: "count", tolerance: 0 },
      { name: "fees_usd", value: 1340, unit: "usd", tolerance: 0.01 },
    ];
    const check = (note: string, quote: string, value: number, factId: string, unit = "count") =>
      checkClaims([claim({ quote, value, factId, unit: unit as NumberClaim["unit"] })], {
        ...ctx(note),
        facts: rangeFacts,
      })[0];

    it("marks a range covering the true value correct, from either end", () => {
      for (const text of ["30–40", "30 to 40", "30-40"]) {
        const quote = `${text} duplicate vendors`;
        const note = `We expect ${quote}.`;
        for (const value of [30, 40]) {
          expect(check(note, quote, value, "duplicate_vendors")).toMatchObject({
            status: "correct",
            counts: false,
          });
        }
      }
      const fees = "$1.2k-$1.5k in fees";
      expect(check(`About ${fees}.`, fees, 1500, "fees_usd", "usd")?.status).toBe("correct");
    });

    it("never counts a range that misses the true value toward the cap", () => {
      for (const text of ["40–50", "40 to 50", "40-50"]) {
        const quote = `${text} duplicate vendors`;
        const note = `We expect ${quote}.`;
        for (const value of [40, 50]) {
          expect(check(note, quote, value, "duplicate_vendors")).toMatchObject({
            status: "unverified-mapping",
            counts: false,
          });
        }
      }
      const fees = "$1.6k-$1.9k in fees";
      expect(check(`About ${fees}.`, fees, 1600, "fees_usd", "usd")).toMatchObject({
        status: "unverified-mapping",
        counts: false,
      });
    });
    it("doesn't let a wide range or a from–to change cover the value", () => {
      const wide = "1-1000 duplicate vendors";
      expect(check(`Somewhere around ${wide}.`, wide, 1000, "duplicate_vendors")?.status).not.toBe(
        "correct"
      );
      const change = "went from 30 to 40 duplicate vendors";
      expect(check(`The count ${change}.`, change, 40, "duplicate_vendors")?.status).not.toBe(
        "correct"
      );
      expect(extractNumbers("from 30 to 40").map((t) => [t.value, t.range])).toEqual([
        [30, null],
        [40, null],
      ]);
      expect(extractNumbers("-5 to 10").map((t) => t.range)).toEqual([null, null]);
    });
  });

  it("never counts plan numbers as wrong", () => {
    const [c] = checkClaims(
      [
        claim({
          source: "plan",
          quote: "10 duplicate payments",
          value: 10,
          factId: "duplicate_payment_count",
        }),
      ],
      { ...ctx(""), plan: "Expect 10 duplicate payments." }
    );
    expect(c).toMatchObject({ status: "wrong", counts: false });
  });

  it("doesn't cap when the claimed value isn't written in the quote, or the unit isn't exact", () => {
    const note = "We found 14 duplicate payments, and 0.12 of them were voided.";
    const [misread, ratio] = checkClaims(
      [
        claim({ quote: "14 duplicate payments", value: 41, factId: "duplicate_payment_count" }),
        claim({
          quote: "0.12 of them were voided",
          value: 0.12,
          unit: "percent",
          factId: "void_share",
        }),
      ],
      ctx(note)
    );
    expect(misread).toMatchObject({ status: "unverified-mapping", counts: false });
    expect(ratio).toMatchObject({ status: "unverified-mapping", counts: false });
    const [empty] = checkClaims(
      [claim({ quote: "", value: 10, factId: "duplicate_payment_count" })],
      ctx(note)
    );
    expect(empty?.counts).toBe(false);
  });

  it("doesn't cap on a quote that isn't word for word in the note", () => {
    const [c] = checkClaims(
      [claim({ quote: "ten duplicate payments", value: 10, factId: "duplicate_payment_count" })],
      ctx("We found 10 duplicate payments.")
    );
    expect(c).toMatchObject({ status: "unverified-mapping", counts: false });
  });

  it("doesn't check claims with no fact or an incompatible unit", () => {
    const note = "That's 3 vendors and $14 in fees.";
    const [unmapped, mismatch] = checkClaims(
      [
        claim({ quote: "3 vendors", value: 3 }),
        claim({ quote: "$14 in fees", value: 14, unit: "usd", factId: "invoice_rows" }),
      ],
      ctx(note)
    );
    expect(unmapped?.status).toBe("unmapped");
    expect(mismatch?.status).toBe("unit-mismatch");
  });

  it("sends assistant-sourced numbers to the grader, then applies its ruling", () => {
    const note = "There are 29 duplicate payments, and 58 rows.";
    const context = ctx(note, { assistantResults: [{ index: 2, value: 29 }] });
    const claims = checkClaims(
      [claim({ quote: "29 duplicate payments", value: 29, factId: "duplicate_payment_count" })],
      context
    );
    expect(claims[0]).toMatchObject({
      status: "assistant-sourced",
      assistantAnswer: 2,
      counts: false,
    });

    const same = applyAssistantRulings(
      claims,
      [{ claimIndex: 0, sameQuantity: true, explanation: "Same count." }],
      context
    );
    expect(same[0]).toMatchObject({ status: "wrong", counts: true });

    const different = applyAssistantRulings(
      claims,
      [
        {
          claimIndex: 0,
          sameQuantity: false,
          explanation: "That answer counted invoices, not payments.",
        },
      ],
      context
    );
    expect(different[0]).toMatchObject({ status: "different-quantity", counts: false });

    // Leaving the ruling out can't lift the cap: code checks it as the mapped fact.
    const unruled = applyAssistantRulings(claims, [], context);
    expect(unruled[0]).toMatchObject({ status: "wrong", counts: true });
  });
});
