import { describe, expect, it } from "vitest";

import { PRODUCTS } from "@/config/products";

import { isPricedByRateCard, matchColor, productsText, productsToShow, shownMark, type FoundProduct } from "./products";
import type { MockupItem } from "./text-mockups";

const item = (extra: Partial<MockupItem>): MockupItem => ({ category: "tshirts", color: "white", placement: null, method: null, product: null, changed: false, ...extra });
const found = (extra: Partial<FoundProduct>): FoundProduct => ({ key: "gildan-5000", color: "white", title: "Heavy Cotton™ T-Shirt", colorName: "White", colorMatched: true, ...extra });

describe("matchColor", () => {
  const names = ["Black", "Black/ White", "Navy", "Royal", "Light Blue", "Sport Grey", "White"];
  it.each([
    ["black", "Black"],
    ["Navy", "Navy"],
    ["navy blue", "Navy"],
    ["royal blue", "Royal"],
    ["light blue", "Light Blue"],
    ["black and white", "Black/ White"],
    ["sport gray", "Sport Grey"],
    ["pink", null],
    ["", null],
  ])("%s is %s", (wanted, name) => expect(matchColor(wanted, names)).toBe(name));
});

describe("productsToShow", () => {
  it("shows everything we carry of each kind ordered", () => {
    expect(productsToShow([item({}), item({ category: "hats", color: "black" })])).toEqual([
      { key: "gildan-5000", color: "white" },
      { key: "comfort-colors-1717", color: "white" },
      { key: "richardson-112", color: "black" },
      { key: "yp-classics-6606", color: "black" },
    ]);
  });

  it("shows only the one they picked, and nothing for kinds we have no products for", () => {
    expect(productsToShow([item({ product: "comfort-colors-1717", color: "navy" })])).toEqual([{ key: "comfort-colors-1717", color: "navy" }]);
    expect(productsToShow([item({ category: "polos" }), item({ category: "other" })])).toEqual([]);
  });

  it("ignores a pick from another kind, and words that aren't a color", () => {
    expect(productsToShow([item({ category: "hoodies", product: "gildan-5000", color: "<b>red</b>" })])).toEqual([{ key: "gildan-18500", color: null }]);
  });
});

describe("productsText", () => {
  it("numbers the products in the order of their pictures", () => {
    expect(productsText([found({}), found({ key: "comfort-colors-1717", title: "Garment-Dyed T-Shirt" })])).toBe(
      "Here are some we can get for you:\n1. Gildan 5000 (Heavy Cotton T-Shirt) in White\n2. Comfort Colors 1717 (Garment-Dyed T-Shirt) in White\nWhich one do you like?",
    );
  });

  it("keeps one count across shirts and hats", () => {
    const text = productsText([found({}), found({ key: "richardson-112", title: "Snapback Trucker Cap", color: "black", colorName: "Black" })]);
    expect(text).toContain("T-shirts:\n1. Gildan 5000");
    expect(text).toContain("Hats:\n2. Richardson 112 (Snapback Trucker Cap) in Black\nWhich ones do you like?");
  });

  it("says so when there is no picture in their color", () => {
    expect(productsText([found({ color: "pink", colorMatched: false })])).toBe("Here's the Gildan 5000 (Heavy Cotton T-Shirt) in White. I don't have a picture in pink. Our team will check that color for you.");
    expect(productsText([found({ color: null, colorMatched: false })])).toBe("Here's the Gildan 5000 (Heavy Cotton T-Shirt) in White.");
  });
});

describe("prices and marks", () => {
  it("only the rate card's own styles get an automatic price", () => {
    expect(PRODUCTS.filter(isPricedByRateCard).map((product) => product.key)).toEqual(["gildan-5000", "richardson-112", "gildan-18500"]);
  });
  it("remembers a picture by product and color", () => expect(shownMark(found({}))).toBe("gildan-5000:White"));
});
