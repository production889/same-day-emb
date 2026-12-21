import { describe, expect, it } from "vitest";

import { businessDaysBetween, businessToday, customerEstimate, estimateQuote, priceText, priceTextToSend, type EstimateInput } from "./pricing";

const TODAY = "2026-11-22";

describe("estimateQuote", () => {
  it("returns nothing until product, quantity and method are known", () => {
    expect(estimateQuote({ category: null, decorationMethod: "dtf", quantity: 50, requestedDate: null }, TODAY)).toBeNull();
    expect(estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity: null, requestedDate: null }, TODAY)).toBeNull();
    expect(estimateQuote({ category: "tshirts", decorationMethod: null, quantity: 50, requestedDate: null }, TODAY)).toBeNull();
    expect(estimateQuote({ category: "other", decorationMethod: "dtf", quantity: 50, requestedDate: null }, TODAY)).toBeNull();
  });

  it("prices 50 supplied polos at cost plus 15% plus $9.50 for a company, with setup as its own line", () => {
    const estimate = estimateQuote(
      { category: "polos", decorationMethod: "embroidery", quantity: 50, requestedDate: "2026-12-20", forCompany: true },
      TODAY,
    );
    // K500 at $12.04: 13.85 + 9.50 = 23.35, rounded up to $23.50.
    expect(estimate).toMatchObject({ perPieceLow: 23.5, perPieceHigh: 27, totalLow: 1225, totalHigh: 1400, setupFee: 50, rushPercent: 0 });
  });

  it("puts setup inside the price each when the order is not for a company", () => {
    const estimate = estimateQuote({ category: "hats", decorationMethod: null, quantity: 12, requestedDate: null }, TODAY);
    // Richardson 112 at $6.75: 7.76 + 12 = $20, plus $50 setup spread over 12.
    expect(estimate).toMatchObject({ decorationMethod: "embroidery", perPieceLow: 24.25, setupFee: 0, totalLow: 291 });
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

  it("prices a gift from the gift sheet: text $25 then $20, a logo $50 then $25, never a setup line", () => {
    expect(own({ ownItemKind: "shirt", designSpot: "left-chest", designKind: "text" })).toMatchObject({ perPieceLow: 25, totalLow: 25, setupFee: 0, firstPiece: null });
    expect(own({ ownItemKind: "other", designSpot: "left-chest", designKind: "text", quantity: 3 })).toMatchObject({ totalLow: 65, setupFee: 0, firstPiece: 25, eachAfter: 20 });
    expect(own({ ownItemKind: "sweatshirt", designSpot: "left-chest", designKind: "logo" })).toMatchObject({ perPieceLow: 50, totalLow: 50, setupFee: 0 });
    expect(own({ ownItemKind: "shirt", designSpot: "other-single", designKind: "logo", quantity: 3 })).toMatchObject({ totalLow: 100, setupFee: 0, firstPiece: 50, eachAfter: 25 });
  });

  it("prices an unknown design as a logo", () => {
    expect(own({ ownItemKind: "shirt", designSpot: "left-chest" })).toMatchObject({ totalLow: 50 });
  });

  it("prices a business from the business sheet, with the logo setup as its own line and none for text", () => {
    const biz = (quantity: number, designKind: "text" | "logo") => own({ ownItemKind: "shirt", designSpot: "left-chest", forCompany: true, quantity, designKind });
    expect(biz(1, "logo")).toMatchObject({ perPieceLow: 35, perPieceHigh: 35, setupFee: 50, totalLow: 85 });
    expect(biz(3, "logo")).toMatchObject({ perPieceLow: 25, setupFee: 50, totalLow: 125 });
    expect(biz(8, "text")).toMatchObject({ perPieceLow: 20, setupFee: 0, totalLow: 160 });
    expect(biz(12, "logo")).toMatchObject({ perPieceLow: 12, totalLow: 194 });
    expect(biz(30, "logo")).toMatchObject({ perPieceLow: 10, totalLow: 350 });
    expect(biz(100, "logo")).toMatchObject({ perPieceLow: 8, totalLow: 850 });
    expect(biz(200, "text")).toMatchObject({ perPieceLow: 7, totalLow: 1400 });
  });

  it("never charges a gift more than the same job for a business", () => {
    for (let quantity = 1; quantity <= 200; quantity += 1) {
      for (const designKind of ["text", "logo"] as const) {
        const gift = own({ ownItemKind: "shirt", designSpot: "left-chest", designKind, quantity })!;
        const business = own({ ownItemKind: "shirt", designSpot: "left-chest", designKind, quantity, forCompany: true })!;
        expect(gift.setupFee).toBe(0);
        // At most a quarter a piece over, from rounding the setup into the price each.
        expect(gift.totalLow).toBeLessThan(business.totalLow + 0.25 * quantity);
      }
    }
    expect(own({ ownItemKind: "shirt", designSpot: "left-chest", designKind: "logo", quantity: 12 })).toMatchObject({ perPieceLow: 16.25, totalLow: 195, setupFee: 0 });
  });

  it("prices a jacket back at $100 for one plus the $50 logo setup, stepping down with quantity", () => {
    const back = (quantity: number, forCompany = false) => own({ ownItemKind: "jacket", designSpot: "large-back", quantity, forCompany });
    expect(back(1)).toMatchObject({ perPieceLow: 150, totalLow: 150, setupFee: 0 });
    expect(back(1, true)).toMatchObject({ perPieceLow: 100, totalLow: 150, setupFee: 50 });
    expect(back(12, true)).toMatchObject({ perPieceLow: 55, totalLow: 710 });
    expect(back(50, true)).toMatchObject({ perPieceLow: 40, totalLow: 2050 });
    expect(own({ ownItemKind: "jacket", designSpot: "large-back", designKind: "text" })).toMatchObject({ totalLow: 100 });
  });

  it("builds a hidden rush into the price: 50% same day, stepping down to 5 business days", () => {
    // TODAY is Sunday 2026-11-22.
    const sash = (requestedDate: string) => own({ ownItemKind: "sash", requestedDate });
    expect(sash("2026-11-22")).toMatchObject({ perPieceLow: 60, rushPercent: 50, rushLabel: null });
    expect(sash("2026-11-23")).toMatchObject({ perPieceLow: 56, rushPercent: 40 });
    expect(sash("2026-11-27")).toMatchObject({ perPieceLow: 44, rushPercent: 10 });
    expect(sash("2026-11-30")).toMatchObject({ perPieceLow: 40, rushPercent: 0 });
    const biz = own({ ownItemKind: "shirt", designSpot: "left-chest", quantity: 12, forCompany: true, requestedDate: "2026-11-23" })!;
    expect(biz).toMatchObject({ perPieceLow: 16.75, setupFee: 50, totalLow: 251 });
    const gift = own({ ownItemKind: "shirt", designSpot: "left-chest", quantity: 2, requestedDate: "2026-11-22" })!;
    expect(gift).toMatchObject({ firstPiece: 75, eachAfter: 37.5, totalLow: 112.5 });
    expect(priceText(gift)).not.toContain("rush");
    expect(customerEstimate(gift)?.rushPercent).toBe(0);
  });

  it("counts business days Monday to Friday", () => {
    expect(businessDaysBetween("2026-11-20", "2026-11-20")).toBe(0);
    expect(businessDaysBetween("2026-11-20", "2026-11-23")).toBe(1);
    expect(businessDaysBetween("2026-11-20", "2026-11-27")).toBe(5);
    expect(businessDaysBetween("2026-11-20", "2026-11-19")).toBeNull();
  });

  it("charges $55 plus $50 setup for a large back logo: two shirts come to the owner's $160", () => {
    expect(own({ ownItemKind: "shirt", designSpot: "large-back", quantity: 2 })).toMatchObject({ perPieceLow: 80, setupFee: 0, totalLow: 160 });
    expect(own({ ownItemKind: "shirt", designSpot: "large-back", quantity: 2, designKind: "text" })).toMatchObject({ perPieceLow: 55, totalLow: 110 });
  });

  it("leaves everything else to the owner", () => {
    expect(own({ ownItemKind: "other", designSpot: "large-back" })).toBeNull();
    expect(own({ ownItemKind: "shirt", designSpot: null })).toBeNull();
    expect(own({ ownItemKind: "shirt", designSpot: "multiple" })).toBeNull();
    expect(own({ ownItemKind: "shirt", designSpot: "left-chest", decorationMethod: "dtf" })).toBeNull();
    expect(own({ ownItemKind: "shirt", designSpot: "left-chest", decorationMethod: null })).toBeNull();
    expect(own({ ownItemKind: "sash", needsPersonPrice: true })).toBeNull();
  });
});

describe("items we supply", () => {
  it("steps the flat amount down by quantity: one polo $34, 12 polos $26", () => {
    const polos = (quantity: number) => estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity, requestedDate: null, forCompany: true, designKind: "text" }, TODAY);
    expect(polos(1)?.perPieceLow).toBe(34);
    expect(polos(3)?.perPieceLow).toBe(30);
    expect(polos(8)?.perPieceLow).toBe(28);
    expect(polos(12)?.perPieceLow).toBe(26);
    expect(polos(200)?.perPieceLow).toBe(22);
  });

  it("prices a personal gift on a supplied garment with the gift sheet: one K500 polo with a logo is $64, not $84", () => {
    const polos = (quantity: number, designKind: "text" | "logo") => estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity, requestedDate: null, designKind }, TODAY)!;
    expect(polos(1, "logo")).toMatchObject({ perPieceLow: 64, totalLow: 64, setupFee: 0 });
    expect(polos(1, "text")).toMatchObject({ totalLow: 34, setupFee: 0 }); // the business price is lower for text
    expect(polos(2, "logo")).toMatchObject({ firstPiece: 64, eachAfter: 39, totalLow: 103 });
    // From 3 pieces the business price with setup inside is lower, so the gift gets that.
    expect(polos(3, "logo")).toMatchObject({ perPieceLow: 46.75, totalLow: 140.25, firstPiece: null });
  });

  it("texts the starting price the functional test expects for 50 supplied polos", () => {
    const estimate = estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity: 50, requestedDate: null, designKind: "logo" }, TODAY)!;
    expect(priceText(estimate)).toContain("Starting price: about $24.50 to $28.25 each, so about $1,225 to $1,413 for 50");
  });

  it("keeps the rate card for DTF", () => {
    expect(estimateQuote({ category: "tshirts", decorationMethod: "dtf", quantity: 13, requestedDate: null }, TODAY)?.perPieceLow).toBe(18);
  });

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
    expect(priceText(shirt(10, true))).toBe("Starting price: $20 each plus a one-time $50 logo setup (none on reorders), so $250 for 10, before tax and any shipping.");
    expect(priceText(shirt(1, true))).toBe("Starting price: $35 plus a one-time $50 logo setup (none on reorders), so $85 for 1, before tax and any shipping.");
    expect(priceText(shirt(1, false))).toBe("Starting price: $50 for 1, before tax and any shipping.");
    expect(priceText(shirt(3, false))).toBe("Starting price: $50 for the first and $25 for each one after, so $100 for 3, before tax and any shipping.");
  });

  it("charges no setup for text on garments we supply", () => {
    const polos = { category: "polos" as const, decorationMethod: "embroidery" as const, quantity: 50, requestedDate: null, forCompany: true };
    expect(estimateQuote({ ...polos, designKind: "text" }, TODAY)).toMatchObject({ setupFee: 0, totalLow: 1175 });
    expect(estimateQuote({ ...polos, designKind: "logo" }, TODAY)).toMatchObject({ setupFee: 50, totalLow: 1225 });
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
