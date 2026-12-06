import { describe, expect, it } from "vitest";

import { approvedLines, priceBreakdown, summarize, totalCents } from "./quote-lines";

const line = (description: string, quantity: number, perPiece: number | null, color: string | null = null) => ({ description, color, quantity, perPiece });

describe("quote lines", () => {
  it("adds up lines, setup and other charges in whole cents", () => {
    expect(totalCents([line("caps", 12, 14.1), line("snapbacks", 12, 19.99)], 30, 12.25)).toBe(16920 + 23988 + 3000 + 1225);
    expect(totalCents([line("caps", 3, 0.1)], 0, 0)).toBe(30);
  });

  it("has no total while a line is unpriced", () => {
    expect(totalCents([line("caps", 12, 14), line("snapbacks", 12, null)], 0, 0)).toBeNull();
  });

  it("allows a free line", () => {
    expect(totalCents([line("caps", 12, 10), line("stickers", 50, 0)], 0, 0)).toBe(12000);
  });

  it("summarizes the lines for lists and messages", () => {
    expect(summarize([line("Flexfit caps", 12, 1, "black"), line("snapbacks", 12, 1)])).toEqual({ product: "black Flexfit caps and snapbacks", quantity: 24 });
    expect(summarize([line("a", 1, 1), line("b", 2, 1), line("c", 3, 1), line("d", 4, 1)])).toEqual({ product: "a, b and 2 more", quantity: 10 });
  });

  it("reads approved lines from either kind of quote", () => {
    const single = { product: "hats", garment_color: "Black", quantity: 80, final_per_piece: 14.25, final_items: null };
    expect(approvedLines(single)).toEqual([{ description: "Black hats", quantity: 80, perPiece: 14.25 }]);
    const many = { ...single, final_per_piece: null, final_items: [{ description: "caps", quantity: 12, perPiece: 14 }, { description: "snapbacks", quantity: 12, perPiece: 19 }] };
    expect(approvedLines(many)).toHaveLength(2);
    expect(approvedLines({ ...single, final_per_piece: null })).toEqual([]);
  });

  it("adds 8.75% sales tax on items and setup, not on shipping, rounded to the cent", () => {
    expect(priceBreakdown([{ quantity: 24, perPiece: 15 }], 50, 12, 0.0875)).toEqual({ itemsCents: 36000, setupCents: 5000, shippingCents: 1200, taxCents: 3588, totalCents: 45788 });
    expect(priceBreakdown([{ quantity: 3, perPiece: 9.99 }], 0, 0, 0.0875).taxCents).toBe(262);
  });

  it("adds no tax at a zero rate", () => {
    expect(priceBreakdown([{ quantity: 10, perPiece: 12 }], 0, 5, 0)).toMatchObject({ taxCents: 0, totalCents: 12500 });
  });
});
