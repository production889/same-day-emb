import { describe, expect, it } from "vitest";

import { blankImageUrl, blankLine, dollarsToCents, isSsImagePath, toGrid, type BlankSku } from "./blanks";

const sku = (colorName: string, sizeName: string, sizeOrder: string, qty: number): BlankSku => ({ sku: `${colorName}-${sizeName}`, colorName, sizeName, sizeOrder, qty, costCents: 312, frontImage: null, swatchImage: null });

describe("toGrid", () => {
  it("puts colors in rows and sizes in S&S's order", () => {
    const grid = toGrid([sku("White", "L", "D", 5), sku("Black", "S", "B", 10), sku("Black", "M", "C", 0), sku("White", "S", "B", 7)]);
    expect(grid.sizes).toEqual(["S", "M", "L"]);
    expect(grid.colors.map((color) => color.name)).toEqual(["Black", "White"]);
    expect(grid.colors[0]?.cells.map((cell) => cell?.qty ?? null)).toEqual([10, 0, null]);
    expect(grid.colors[1]?.totalQty).toBe(12);
  });
});

describe("dollarsToCents", () => {
  it("reads S&S prices", () => {
    expect(dollarsToCents(3.12)).toBe(312);
    expect(dollarsToCents("2.5")).toBe(250);
    expect(dollarsToCents(null)).toBeNull();
    expect(dollarsToCents(-1)).toBeNull();
  });
});

describe("S&S images", () => {
  it("accepts only S&S image paths", () => {
    expect(isSsImagePath("Images/Color/17130_f_fm.jpg")).toBe(true);
    expect(isSsImagePath("Images/../secret.jpg")).toBe(false);
    expect(isSsImagePath("https://evil.test/x.jpg")).toBe(false);
    expect(isSsImagePath("Images/Color/x.svg")).toBe(false);
    expect(blankImageUrl("Images/Style/39_fm.jpg")).toBe("/admin/blanks/image?p=Images%2FStyle%2F39_fm.jpg");
    expect(blankImageUrl(null)).toBeNull();
  });
});

describe("blankLine", () => {
  const style = { brandName: "Gildan", styleName: "5000", title: "Heavy Cotton T-Shirt" };
  it("names the color and style, totals the sizes and lists them, with no price", () => {
    const line = blankLine(style, "Black", [
      { size: "S", qty: 10 },
      { size: "M", qty: 0 },
      { size: "2XL", qty: 2 },
    ]);
    expect(line).toEqual({ description: "Black Gildan 5000 Heavy Cotton T-Shirt (S 10, 2XL 2)", style: "Gildan 5000", quantity: 12 });
    expect(line).not.toHaveProperty("unitCents");
  });
  it("stays within 120 characters", () => {
    const line = blankLine({ ...style, title: "A very long title ".repeat(10) }, "Heather Military Green", [{ size: "S", qty: 1 }, { size: "M", qty: 2 }, { size: "L", qty: 3 }, { size: "XL", qty: 4 }]);
    expect(line.description.length).toBeLessThanOrEqual(120);
    expect(line.description.endsWith("(S 1, M 2, L 3, XL 4)")).toBe(true);
  });
});
