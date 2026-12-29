import { describe, expect, it } from "vitest";

import {
  CONDITIONS,
  CONDITION_LABELS,
  NO_SIZE,
  ONE_SIZE,
  SIZE_NOT_APPLICABLE,
  blanksSearchFor,
  compareLocations,
  groupByLocation,
  hasStyleNumber,
  inventoryTotals,
  itemLabel,
  normalizeBrand,
  normalizeCategory,
  normalizeColor,
  normalizeLocation,
  normalizeSize,
  normalizeStyle,
  parseQty,
  readInventoryInput,
  reviewReasons,
  sizeRank,
  type InventoryInput,
} from "./inventory";

const typed = (overrides: Partial<InventoryInput> = {}): InventoryInput => ({
  category: "POLY SHIRT",
  style: "ST35Ø",
  brand: "sport tek",
  color: "BLK",
  size: "xxl",
  qty: "3",
  condition: "new",
  location: "box #8",
  useFor: "",
  notes: "",
  flagged: false,
  ...overrides,
});

describe("normalizing what the count sheets say", () => {
  it("spells categories one way", () => {
    expect(normalizeCategory("LONGSLEEVE")).toBe("Long sleeve");
    expect(normalizeCategory("  poly   shirt ")).toBe("Poly shirt");
  });

  it("reads style numbers with slashed zeros, and keeps descriptions as typed", () => {
    expect(normalizeStyle("ST35Ø")).toBe("ST350");
    expect(normalizeStyle("k110")).toBe("K110");
    expect(normalizeStyle("LS19001/PI7766")).toBe("LS19001/PI7766");
    expect(normalizeStyle("cp-buck2-mn")).toBe("CP-BUCK2-MN");
    expect(normalizeStyle("heavy blend")).toBe("heavy blend");
    expect(normalizeStyle("6.5 ounce")).toBe("6.5 ounce");
    expect(normalizeStyle("  ")).toBeNull();
  });

  it("tells a style number from a description", () => {
    expect(hasStyleNumber("ST350LS")).toBe(true);
    expect(hasStyleNumber("8-DG004")).toBe(true);
    expect(hasStyleNumber("S# M2580")).toBe(true);
    expect(hasStyleNumber("heavy blend")).toBe(false);
    expect(hasStyleNumber("6.5 ounce")).toBe(false);
    expect(hasStyleNumber("heavy blend 3000-LTC")).toBe(false);
    expect(hasStyleNumber(null)).toBe(false);
  });

  it("spells the same brand the same way, and treats No tag as no brand", () => {
    expect(normalizeBrand("PORT & CO")).toBe("Port & Company");
    expect(normalizeBrand("Port&Co")).toBe("Port & Company");
    expect(normalizeBrand("PORT AUTH")).toBe("Port Authority");
    expect(normalizeBrand("SPORTTEK")).toBe("Sport-Tek");
    expect(normalizeBrand("LA APPAREL")).toBe("Los Angeles Apparel");
    expect(normalizeBrand("NO TAG")).toBeNull();
    expect(normalizeBrand("none")).toBeNull();
    expect(normalizeBrand("")).toBeNull();
    expect(normalizeBrand("Travis Mathew")).toBe("Travis Mathew");
  });

  it("writes colors out", () => {
    expect(normalizeColor("BLK")).toBe("Black");
    expect(normalizeColor("spec red")).toBe("Speckle red");
    expect(normalizeColor("LIGHT  GRAY")).toBe("Light gray");
  });

  it("writes sizes the shop's way", () => {
    expect(normalizeSize("xxl")).toBe("2XL");
    expect(normalizeSize("2xl")).toBe("2XL");
    expect(normalizeSize("3XLR")).toBe("3XLR");
    expect(normalizeSize("youth s")).toBe("Youth S");
    expect(normalizeSize("YOUTH XL")).toBe("Youth XL");
    expect(normalizeSize("ladies m")).toBe("Women's M");
    expect(normalizeSize("women l")).toBe("Women's L");
    expect(normalizeSize("18m")).toBe("18M");
    expect(normalizeSize("12/18m")).toBe("12/18M");
    expect(normalizeSize("4x-5x")).toBe("4XL-5XL");
    expect(normalizeSize("one size")).toBe(ONE_SIZE);
    expect(normalizeSize("OSFA")).toBe(ONE_SIZE);
    expect(normalizeSize("")).toBe("");
  });

  it("keeps N/A and No size as the sheet wrote them, never as One size", () => {
    expect(normalizeSize("N/A")).toBe(SIZE_NOT_APPLICABLE);
    expect(normalizeSize("n/a")).toBe(SIZE_NOT_APPLICABLE);
    expect(normalizeSize("NA")).toBe(SIZE_NOT_APPLICABLE);
    expect(normalizeSize("NO SIZE")).toBe(NO_SIZE);
    expect(normalizeSize("nosize")).toBe(NO_SIZE);
    expect(new Set([normalizeSize("N/A"), normalizeSize("no size"), normalizeSize("one size")]).size).toBe(3);
  });

  it("keeps other sheet sizes it has no rule for, in capitals", () => {
    expect(normalizeSize("youth")).toBe("YOUTH");
    expect(normalizeSize("12-18M")).toBe("12-18M");
    expect(normalizeSize("S WOMEN")).toBe("S WOMEN");
  });

  it("orders sizes as they are read", () => {
    const sizes = ["XL", "Youth S", "S", "6M", "2XL", ONE_SIZE, "Women's M", "M"];
    expect([...sizes].sort((a, b) => sizeRank(a) - sizeRank(b))).toEqual([ONE_SIZE, "6M", "Youth S", "S", "M", "XL", "2XL", "Women's M"]);
    expect([NO_SIZE, "S", SIZE_NOT_APPLICABLE, ONE_SIZE].sort((a, b) => sizeRank(a) - sizeRank(b))).toEqual([ONE_SIZE, SIZE_NOT_APPLICABLE, NO_SIZE, "S"]);
  });

  it("spells boxes one way and orders them by number", () => {
    expect(normalizeLocation("box #21")).toBe("Box 21");
    expect(normalizeLocation("BOX 21")).toBe("Box 21");
    expect(normalizeLocation("#9")).toBe("Box 9");
    expect(normalizeLocation("display")).toBe("Display");
    expect(normalizeLocation("")).toBeNull();
    expect(["Box 21", null, "Display", "Box 9"].sort(compareLocations)).toEqual(["Box 9", "Box 21", "Display", null]);
  });

  it("takes whole counts from 0 up only", () => {
    expect(parseQty("0")).toBe(0);
    expect(parseQty(" 46 ")).toBe(46);
    expect(parseQty("-1")).toBeNull();
    expect(parseQty("2.5")).toBeNull();
    expect(parseQty("")).toBeNull();
    expect(parseQty("1000000")).toBeNull();
  });
});

describe("one row from the form", () => {
  it("tidies every field", () => {
    expect(readInventoryInput(typed())).toEqual({
      fields: { category: "Poly shirt", style: "ST350", brand: "Sport-Tek", color: "Black", size: "2XL", qty: 3, condition: "new", location: "Box 8", useFor: null, notes: null, flagged: false },
    });
  });

  it("refuses a row without what the sheet always has", () => {
    expect(readInventoryInput(typed({ category: " " }))).toEqual({ problem: "category" });
    expect(readInventoryInput(typed({ color: "" }))).toEqual({ problem: "color" });
    expect(readInventoryInput(typed({ size: "" }))).toEqual({ problem: "size" });
    expect(readInventoryInput(typed({ qty: "lots" }))).toEqual({ problem: "qty" });
    expect(readInventoryInput(typed({ condition: "like new" }))).toEqual({ problem: "condition" });
    expect(readInventoryInput(typed({ condition: "" }))).toEqual({ problem: "condition" });
  });

  it("records a condition the sheet left blank as Not recorded, not as New", () => {
    const read = readInventoryInput(typed({ condition: "unknown" }));
    expect(read).toEqual({ fields: expect.objectContaining({ condition: "unknown" }) });
    expect(CONDITION_LABELS.unknown).toBe("Not recorded");
  });

  it("keeps the conditions rows already have", () => {
    expect(CONDITIONS.slice(0, 3)).toEqual(["new", "washed", "damaged"]);
    for (const condition of ["new", "washed", "damaged"]) expect(readInventoryInput(typed({ condition }))).toEqual({ fields: expect.objectContaining({ condition }) });
  });
});

describe("needs review", () => {
  const fields = (overrides: Partial<InventoryInput> = {}) => {
    const read = readInventoryInput(typed(overrides));
    if (!("fields" in read)) throw new Error("bad row");
    return read.fields;
  };

  it("is empty for a complete row", () => {
    expect(reviewReasons(fields())).toEqual([]);
  });

  it("lists what the sheet would send to Needs Review", () => {
    expect(reviewReasons(fields({ style: "heavy blend", brand: "no tag", location: "" }))).toEqual(["no-style", "no-brand", "no-location"]);
    expect(reviewReasons(fields({ condition: "damaged", flagged: true }))).toEqual(["flagged", "damaged"]);
  });

  it("sends a row whose condition was not recorded to Needs Review", () => {
    expect(reviewReasons(fields({ condition: "unknown" }))).toEqual(["no-condition"]);
    expect(reviewReasons(fields({ condition: "washed" }))).toEqual([]);
  });
});

describe("the page's lists", () => {
  const row = (location: string | null, size: string, qty: number, brand: string | null = "Gildan") => ({ location, size, qty, brand, category: "Shirt", style: null, color: "Black", reasons: brand === null ? ["no-brand" as const] : [] });

  it("groups rows by box, in box order, sizes in order", () => {
    const groups = groupByLocation([row("Box 21", "XL", 1), row("Box 9", "L", 2), row(null, "M", 1), row("Box 9", "S", 4)]);
    expect(groups.map((group) => group.location)).toEqual(["Box 9", "Box 21", null]);
    expect(groups[0]?.items.map((item) => item.size)).toEqual(["S", "L"]);
  });

  it("counts pieces, rows that ran out, boxes and rows to review", () => {
    expect(inventoryTotals([row("Box 9", "S", 4), row("Box 9", "M", 0), row("Box 12", "L", 6, null), row(null, "XL", 1)])).toEqual({ rows: 4, pieces: 11, out: 1, places: 2, toReview: 1 });
  });

  it("names an item in one line", () => {
    expect(itemLabel({ category: "Poly shirt", style: "ST350", brand: "Sport-Tek", color: "Black", size: "L" })).toBe("Sport-Tek ST350 Poly shirt Black L");
    expect(itemLabel({ category: "Tote", style: null, brand: null, color: "Pink", size: ONE_SIZE })).toBe("Tote Pink");
  });

  it("links a style number to the S&S lookup, never a description", () => {
    expect(blanksSearchFor("ST350")).toBe("/admin/blanks?q=ST350");
    expect(blanksSearchFor("heavy blend")).toBeNull();
  });
});
