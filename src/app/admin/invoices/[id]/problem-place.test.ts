import { describe, expect, it } from "vitest";

import { problemPlace } from "./problem-place";

const items = [{ kind: "setup" }, { kind: "item" }, { kind: "item" }] as const;

describe("problemPlace", () => {
  it("numbers item fields by row, leaving out fees", () => {
    expect(problemPlace({ field: "price", item: 2 }, [...items], false)).toEqual({ section: "items", target: "field-price_1" });
    expect(problemPlace({ field: "quantity", item: 1 }, [...items], false).target).toBe("field-qty_0");
    expect(problemPlace({ field: "price", item: 0 }, [...items], false).target).toBe("items");
  });
  it("links to the field for the rest", () => {
    expect(problemPlace({ field: "paymentTerms" }, [], false)).toEqual({ section: "details", target: "field-paymentTerms" });
    expect(problemPlace({ field: "customerName" }, [], false).target).toBe("client");
  });
  it("has nothing to type for a quote's pricing", () => {
    expect(problemPlace({ field: "price", item: 1 }, [...items], true).target).toBeNull();
    expect(problemPlace({ field: "tax" }, [], true).target).toBeNull();
  });
});
