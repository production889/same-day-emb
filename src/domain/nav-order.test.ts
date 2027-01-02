import { describe, expect, it } from "vitest";

import { MAX_SAVED_SECTIONS, applyOrder, cleanOrder, isDefaultOrder, moveSection } from "./nav-order";

const items = (...sections: string[]) => sections.map((section) => ({ section }));
const sections = (list: { section: string }[]) => list.map((item) => item.section);

describe("cleanOrder", () => {
  it("keeps known, unrepeated names in order", () => {
    expect(cleanOrder(["invoices", "today", "invoices", "nope", 3, null], ["today", "quotes", "invoices"])).toEqual(["invoices", "today"]);
  });
  it("refuses anything that is not a list", () => {
    for (const bad of [null, undefined, "today", { 0: "today" }, 7]) expect(cleanOrder(bad, ["today"])).toEqual([]);
  });
  it("reads no more than the limit", () => {
    const known = Array.from({ length: MAX_SAVED_SECTIONS + 5 }, (_, index) => `s${index}`);
    expect(cleanOrder(known, known)).toHaveLength(MAX_SAVED_SECTIONS);
  });
});

describe("applyOrder", () => {
  const defaults = items("today", "quotes", "floor", "invoices", "customers");

  it("keeps the default order when nothing is saved", () => {
    expect(sections(applyOrder(defaults, null))).toEqual(["today", "quotes", "floor", "invoices", "customers"]);
    expect(sections(applyOrder(defaults, []))).toEqual(["today", "quotes", "floor", "invoices", "customers"]);
  });
  it("follows the saved order", () => {
    expect(sections(applyOrder(defaults, ["invoices", "today", "quotes", "floor", "customers"]))).toEqual(["invoices", "today", "quotes", "floor", "customers"]);
  });
  it("skips items the person no longer has", () => {
    expect(sections(applyOrder(items("today", "invoices"), ["staff", "invoices", "today"]))).toEqual(["invoices", "today"]);
  });
  it("puts a new item after the one before it by default", () => {
    // "floor" came later: by default it follows "quotes".
    expect(sections(applyOrder(defaults, ["invoices", "customers", "quotes", "today"]))).toEqual(["invoices", "customers", "quotes", "floor", "today"]);
  });
  it("puts a new first item first", () => {
    expect(sections(applyOrder(items("eos", "today", "quotes"), ["quotes", "today"]))).toEqual(["eos", "quotes", "today"]);
  });
  it("places several new items in their default order", () => {
    expect(sections(applyOrder(defaults, ["customers", "today"]))).toEqual(["customers", "today", "quotes", "floor", "invoices"]);
  });
  it("never adds or loses an item", () => {
    const result = applyOrder(defaults, ["customers", "customers", "ghost", "today"]);
    expect([...sections(result)].sort()).toEqual(["customers", "floor", "invoices", "quotes", "today"]);
  });
});

describe("moveSection", () => {
  const order = ["today", "quotes", "invoices"];
  it("moves up and down", () => {
    expect(moveSection(order, "invoices", -1)).toEqual(["today", "invoices", "quotes"]);
    expect(moveSection(order, "today", 1)).toEqual(["quotes", "today", "invoices"]);
  });
  it("stays put at the ends or for a missing section", () => {
    expect(moveSection(order, "today", -1)).toEqual(order);
    expect(moveSection(order, "invoices", 1)).toEqual(order);
    expect(moveSection(order, "ghost", 1)).toEqual(order);
  });
});

describe("isDefaultOrder", () => {
  it("compares in order", () => {
    expect(isDefaultOrder(["a", "b"], ["a", "b"])).toBe(true);
    expect(isDefaultOrder(["b", "a"], ["a", "b"])).toBe(false);
    expect(isDefaultOrder(["a"], ["a", "b"])).toBe(false);
  });
});
