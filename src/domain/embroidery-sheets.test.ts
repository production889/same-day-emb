import { afterEach, describe, expect, it } from "vitest";

import { BLANK_COSTS, MARKUP_PERCENT, STITCHING_COSTS, TYPICAL_STITCHES } from "@/config/embroidery-costs";
import { RATE_CARD } from "@/config/pricing";

import {
  bulkSheet,
  customerItemPriceEach,
  garmentCostEach,
  garmentPriceEach,
  missingCosts,
  personalizedSheet,
} from "./embroidery-sheets";
import { estimateQuote } from "./pricing";

// Test numbers only, not the owner's: they are put back after each test.
const saved = structuredClone({ BLANK_COSTS, STITCHING_COSTS, TYPICAL_STITCHES, MARKUP_PERCENT });

function fillTestCosts() {
  BLANK_COSTS.polos.costEach = 10;
  BLANK_COSTS.hats.costEach = 4;
  Object.assign(STITCHING_COSTS, { perThousandStitches: 1, laborEach: 2, suppliesEach: 0.5, customerItemHandlingEach: 1 });
  Object.assign(TYPICAL_STITCHES, { leftChest: 6000, largeBack: 30000, hatFront: 8000, otherSingle: 4000 });
  MARKUP_PERCENT.bulk = [100, 90, 80, 70, 60];
  MARKUP_PERCENT.personalized = 150;
  MARKUP_PERCENT.customerItems = 100;
}

afterEach(() => {
  for (const key of Object.keys(BLANK_COSTS) as Array<keyof typeof BLANK_COSTS>) BLANK_COSTS[key].costEach = saved.BLANK_COSTS[key].costEach;
  Object.assign(STITCHING_COSTS, saved.STITCHING_COSTS);
  Object.assign(TYPICAL_STITCHES, saved.TYPICAL_STITCHES);
  MARKUP_PERCENT.bulk = [...saved.MARKUP_PERCENT.bulk];
  MARKUP_PERCENT.personalized = saved.MARKUP_PERCENT.personalized;
  MARKUP_PERCENT.customerItems = saved.MARKUP_PERCENT.customerItems;
});

describe("as shipped, with no costs filled in", () => {
  it("gives no cost-based price and lists every missing cost", () => {
    expect(garmentPriceEach("polos", "left-chest", 24)).toBeNull();
    expect(customerItemPriceEach("hat-front")).toBeNull();
    expect(bulkSheet().every((row) => row.tiers.every((cell) => cell.priceEach === null))).toBe(true);
    expect(missingCosts()).toContain("cost per 1,000 stitches");
    expect(missingCosts()).toContain("bulk markup 144+");
    expect(missingCosts()).toContain("blank cost: Gildan 18500 Heavy Blend Hoodie");
  });

  it("leaves customer estimates on the rate card", () => {
    const estimate = estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity: 24, requestedDate: null, forCompany: true }, "2026-12-21");
    expect(estimate?.perPieceLow).toBe(RATE_CARD.polos.embroidery![2]);
  });

  it("keeps the owner's fixed prices for items customers bring", () => {
    const fixed = personalizedSheet().customerItems.filter((row) => row.fixed).map((row) => row.priceEach);
    expect(fixed).toEqual([40, 15, 55]);
  });
});

describe("with costs filled in", () => {
  it("works out cost as blank plus stitches, labor and supplies", () => {
    fillTestCosts();
    // 10 blank + 6 (6,000 stitches at $1) + 2 labor + 0.5 supplies
    expect(garmentCostEach("polos", "left-chest")).toBe(18.5);
  });

  it("uses the tier markup for bulk and the personalized markup below 12 pieces", () => {
    fillTestCosts();
    expect(garmentPriceEach("polos", "left-chest", 12)).toBe(37); // 18.5 × 2.0
    expect(garmentPriceEach("polos", "left-chest", 24)).toBe(35.25); // 18.5 × 1.9 = 35.15, rounded up
    expect(garmentPriceEach("polos", "left-chest", 200)).toBe(29.75); // 18.5 × 1.6 = 29.6, rounded up
    expect(garmentPriceEach("polos", "left-chest", 1)).toBe(46.25); // 18.5 × 2.5
    expect(garmentPriceEach("polos", "left-chest", 0)).toBeNull();
  });

  it("prices a garment only when its own blank cost is known", () => {
    fillTestCosts();
    expect(garmentPriceEach("hoodies", "left-chest", 24)).toBeNull();
  });

  it("puts the cost-based price into the customer estimate, with setup and rush on top as before", () => {
    fillTestCosts();
    const company = estimateQuote({ category: "polos", decorationMethod: "embroidery", quantity: 24, requestedDate: null, forCompany: true }, "2026-12-21");
    expect(company).toMatchObject({ perPieceLow: 35.25, setupFee: 50, totalLow: 35.25 * 24 + 50 });
    const hats = estimateQuote({ category: "hats", decorationMethod: null, quantity: 48, requestedDate: null, forCompany: true }, "2026-12-21");
    // 4 blank + 8 + 2 + 0.5 = 14.5, × 1.8 (48+ tier) = 26.1 → 26.25
    expect(hats?.perPieceLow).toBe(26.25);
  });

  it("keeps print on the rate card", () => {
    fillTestCosts();
    const print = estimateQuote({ category: "polos", decorationMethod: "dtf", quantity: 24, requestedDate: null }, "2026-12-21");
    expect(print?.perPieceLow).toBe(RATE_CARD.polos.dtf![2]);
  });

  it("prices other items customers bring from cost, but never over the owner's fixed prices", () => {
    fillTestCosts();
    // 8 + 2 + 0.5 + 1 handling = 11.5, × 2
    expect(customerItemPriceEach("hat-front")).toBe(23);
    const ownLeftChest = estimateQuote({ category: null, decorationMethod: "embroidery", quantity: 10, requestedDate: null, ownItems: true, ownItemKind: "shirt", designSpot: "left-chest", forCompany: true }, "2026-12-21");
    expect(ownLeftChest?.perPieceLow).toBe(15);
    const jacket = estimateQuote({ category: null, decorationMethod: "embroidery", quantity: 10, requestedDate: null, ownItems: true, ownItemKind: "other", designSpot: "left-chest", forCompany: true }, "2026-12-21");
    expect(jacket?.perPieceLow).toBe(19); // 6 + 2 + 0.5 + 1 = 9.5, × 2
    const twoSpots = estimateQuote({ category: null, decorationMethod: "embroidery", quantity: 10, requestedDate: null, ownItems: true, ownItemKind: "other", designSpot: "multiple" }, "2026-12-21");
    expect(twoSpots).toBeNull();
  });
});
