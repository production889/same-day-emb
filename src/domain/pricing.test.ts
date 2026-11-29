import { describe, expect, it } from "vitest";

import { businessToday, estimateQuote } from "./pricing";

const TODAY = "2026-11-22";

describe("estimateQuote", () => {
  it("returns nothing until product, quantity and method are known", () => {
    expect(estimateQuote({ category: null, decorationMethod: "dtf", quantity: 50, requestedDate: null }, TODAY)).toBeNull();
    expect(estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity: null, requestedDate: null }, TODAY)).toBeNull();
    expect(estimateQuote({ category: "tshirts", decorationMethod: null, quantity: 50, requestedDate: null }, TODAY)).toBeNull();
    expect(estimateQuote({ category: "other", decorationMethod: "dtf", quantity: 50, requestedDate: null }, TODAY)).toBeNull();
  });

  it("prices 50 embroidered polos from the 48+ tier with no rush or setup fee", () => {
    const estimate = estimateQuote(
      { category: "polos", decorationMethod: "embroidery", quantity: 50, requestedDate: "2026-12-20" },
      TODAY,
    );
    expect(estimate).toMatchObject({ perPieceLow: 23, perPieceHigh: 26.5, totalLow: 1150, totalHigh: 1325, setupFee: 0, rushPercent: 0 });
  });

  it("adds the digitizing fee to small embroidery orders", () => {
    const estimate = estimateQuote({ category: "hats", decorationMethod: null, quantity: 12, requestedDate: null }, TODAY);
    expect(estimate).toMatchObject({ decorationMethod: "embroidery", perPieceLow: 25, setupFee: 35, totalLow: 335 });
  });

  it("applies the rush surcharge for a next-day deadline", () => {
    const estimate = estimateQuote(
      { category: "tshirts", decorationMethod: "dtf", quantity: 200, requestedDate: "2026-11-23" },
      TODAY,
    );
    expect(estimate).toMatchObject({ perPieceLow: 14.25, rushPercent: 50 });
  });

  it("does not quote printed hats", () => {
    expect(estimateQuote({ category: "hats", decorationMethod: "dtf", quantity: 50, requestedDate: null }, TODAY)).toBeNull();
  });

  it("ignores dates in the past or malformed", () => {
    const past = estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity: 50, requestedDate: "2026-01-01" }, TODAY);
    const bad = estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity: 50, requestedDate: "soon" }, TODAY);
    expect(past?.rushPercent).toBe(0);
    expect(bad?.rushPercent).toBe(0);
  });
});

describe("businessToday", () => {
  it("uses the business time zone, not UTC", () => {
    expect(businessToday(new Date("2026-11-23T05:00:00Z"))).toBe("2026-11-22");
  });
});
