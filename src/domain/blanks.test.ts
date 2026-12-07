import { describe, expect, it } from "vitest";

import { dollarsToCents, toGrid, type BlankSku } from "./blanks";

const sku = (colorName: string, sizeName: string, sizeOrder: string, qty: number): BlankSku => ({ sku: `${colorName}-${sizeName}`, colorName, sizeName, sizeOrder, qty, costCents: 312 });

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
