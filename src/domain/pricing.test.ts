import { describe, expect, it } from "vitest";

import { businessToday, estimateQuote, priceText, priceTextToSend, type EstimateInput } from "./pricing";

const TODAY = "2026-11-22";

describe("estimateQuote", () => {
  it("returns nothing until product, quantity and method are known", () => {
    expect(estimateQuote({ category: null, decorationMethod: "dtf", quantity: 50, requestedDate: null }, TODAY)).toBeNull();
    expect(estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity: null, requestedDate: null }, TODAY)).toBeNull();
    expect(estimateQuote({ category: "tshirts", decorationMethod: null, quantity: 50, requestedDate: null }, TODAY)).toBeNull();
    expect(estimateQuote({ category: "other", decorationMethod: "dtf", quantity: 50, requestedDate: null }, TODAY)).toBeNull();
  });

  it("prices 50 embroidered polos from the 48+ tier for a company, with setup as its own line", () => {
    const estimate = estimateQuote(
      { category: "polos", decorationMethod: "embroidery", quantity: 50, requestedDate: "2026-12-20", forCompany: true },
      TODAY,
    );
    expect(estimate).toMatchObject({ perPieceLow: 23, perPieceHigh: 26.5, totalLow: 1200, totalHigh: 1375, setupFee: 50, rushPercent: 0 });
  });

  it("puts setup inside the price each when the order is not for a company", () => {
    const estimate = estimateQuote({ category: "hats", decorationMethod: null, quantity: 12, requestedDate: null }, TODAY);
    expect(estimate).toMatchObject({ decorationMethod: "embroidery", perPieceLow: 29.25, setupFee: 0, totalLow: 351 });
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

describe("customers' own items", () => {
  const own = (extra: Partial<EstimateInput>) =>
    estimateQuote({ category: "other", decorationMethod: "embroidery", quantity: 1, requestedDate: null, ownItems: true, ...extra }, TODAY);

  it("charges $40 flat for a sash, with no setup, even for a company", () => {
    expect(own({ ownItemKind: "sash", quantity: 2, forCompany: true })).toMatchObject({ perPieceLow: 40, perPieceHigh: 40, totalLow: 80, totalHigh: 80, setupFee: 0 });
  });

  it("charges $15 plus $50 setup for a left-chest logo, shown separately only to a company", () => {
    expect(own({ ownItemKind: "shirt", designSpot: "left-chest" })).toMatchObject({ perPieceLow: 65, setupFee: 0, totalLow: 65 });
    expect(own({ ownItemKind: "shirt", designSpot: "left-chest", quantity: 10, forCompany: true })).toMatchObject({ perPieceLow: 15, setupFee: 50, totalLow: 200 });
  });

  it("charges $55 plus $50 setup for a large back: two shirts come to the owner's $160", () => {
    expect(own({ ownItemKind: "shirt", designSpot: "large-back", quantity: 2 })).toMatchObject({ perPieceLow: 80, setupFee: 0, totalLow: 160 });
  });

  it("never spreads the setup so it comes up short", () => {
    for (let quantity = 1; quantity <= 60; quantity += 1) {
      const total = own({ ownItemKind: "shirt", designSpot: "left-chest", quantity })?.totalLow ?? 0;
      expect(total).toBeGreaterThanOrEqual(15 * quantity + 50);
      expect(total).toBeLessThan(15.25 * quantity + 50);
    }
  });

  it("leaves everything else to the owner", () => {
    expect(own({ ownItemKind: "other", designSpot: "large-back" })).toBeNull();
    expect(own({ ownItemKind: "sweatshirt", designSpot: "left-chest" })).toBeNull();
    expect(own({ ownItemKind: "shirt", designSpot: "multiple" })).toBeNull();
    expect(own({ ownItemKind: "shirt", designSpot: "left-chest", decorationMethod: "dtf" })).toBeNull();
    expect(own({ ownItemKind: "shirt", designSpot: "left-chest", decorationMethod: null })).toBeNull();
    expect(own({ ownItemKind: "sash", requestedDate: "2026-11-24" })).toBeNull();
    expect(own({ ownItemKind: "sash", needsPersonPrice: true })).toBeNull();
  });
});

describe("items we supply", () => {
  const tees: EstimateInput = { category: "tshirts", decorationMethod: "dtf", quantity: 13, requestedDate: null };
  it("gives no price for mixed orders, several spots or a large back", () => {
    expect(estimateQuote(tees, TODAY)).not.toBeNull();
    expect(estimateQuote({ ...tees, needsPersonPrice: true }, TODAY)).toBeNull();
    expect(estimateQuote({ ...tees, designSpot: "multiple" }, TODAY)).toBeNull();
    expect(estimateQuote({ ...tees, designSpot: "large-back" }, TODAY)).toBeNull();
  });
});

describe("the price text", () => {
  const shirt = (quantity: number, forCompany: boolean) =>
    estimateQuote({ category: "tshirts", decorationMethod: "embroidery", quantity, requestedDate: null, ownItems: true, ownItemKind: "shirt", designSpot: "left-chest", forCompany }, TODAY)!;
  const asked = [{ role: "user" as const, content: "one shirt, left chest" }];

  it("shows setup to a company and leaves it out for anyone else", () => {
    expect(priceText(shirt(10, true))).toBe("Starting price: about $15 to $17.25 each plus a one-time $50 setup, so about $200 to $223 for 10, before tax and any shipping. Our team confirms the final price.");
    expect(priceText(shirt(1, false))).toBe("Starting price: about $65 to $75 for 1, before tax and any shipping. Our team confirms the final price.");
  });

  it("is sent once, then again only when the customer asks or the price changes", () => {
    const first = priceTextToSend(shirt(1, false), "left-chest", asked);
    expect(first).not.toBeNull();
    const after = [...asked, { role: "assistant" as const, content: `Got it! ${first}` }];
    expect(priceTextToSend(shirt(1, false), "left-chest", [...after, { role: "user", content: "black please" }])).toBeNull();
    expect(priceTextToSend(shirt(1, false), "left-chest", [...after, { role: "user", content: "How much again?" }])).toBe(first);
    expect(priceTextToSend(shirt(2, false), "left-chest", [...after, { role: "user", content: "make it two" }])).toContain("for 2");
  });

  it("waits until the design spot is known for items we supply, and says nothing without a rule", () => {
    const hats = estimateQuote({ category: "hats", decorationMethod: "embroidery", quantity: 6, requestedDate: null }, TODAY);
    expect(priceTextToSend(hats, null, asked)).toBeNull();
    expect(priceTextToSend(hats, "other-single", asked)).toContain("Richardson 112");
    expect(priceTextToSend(null, "left-chest", asked)).toBeNull();
  });
});
