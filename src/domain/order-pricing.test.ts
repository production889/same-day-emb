import { describe, expect, it } from "vitest";

import { ORDER_RULES_VERSION } from "@/config/order-rules";

import { readDeadline } from "./deadline-terms";
import { compareScenarios, priceOrder, styleMatches } from "./order-pricing";
import { applyChange, emptyOrder, isStale, type ChangeEvent, type OrderState } from "./order-state";

const TODAY = "2026-12-20";
const NOW = "2026-12-20T18:00:00.000Z";
const OPTIONS = { todayIso: TODAY, now: NOW };

function build(events: ChangeEvent[], start: OrderState = emptyOrder()): OrderState {
  return events.reduce((state, event) => {
    const result = applyChange(state, event);
    if (!result.ok) throw new Error(result.error);
    return result.state;
  }, start);
}
const customer = (eventId: string, operations: ChangeEvent["operations"]): ChangeEvent => ({ eventId, source: "customer", operations });

function item(id: string, fields: Partial<Record<string, unknown>>): ChangeEvent["operations"] {
  return [{ op: "add-item", id }, ...Object.entries(fields).map(([field, value]) => ({ op: "set-item", id, field, value }) as ChangeEvent["operations"][number])];
}

describe("pricing by line", () => {
  const mixed = build([
    customer("m1", [
      ...item("polos", { supply: "shop", category: "polos", quantity: 2, method: "embroidery", placements: ["left chest"] }),
      ...item("ls", { supply: "shop", category: "tshirts", style: "long-sleeve shirt", quantity: 2, method: "dtf", placements: ["full front"] }),
      ...item("hats", { supply: "shop", category: "hats", quantity: 5, method: "embroidery", placements: ["front"] }),
    ]),
  ]);
  const estimate = priceOrder(mixed, OPTIONS);

  it("prices polos and hats from their own rows, not one unit rate", () => {
    expect(estimate.lines.map((line) => [line.itemId, line.method, line.perPieceLow, line.lineLow])).toEqual([
      ["polos", "embroidery", 36, 72],
      ["hats", "embroidery", 30, 150],
    ]);
  });

  it("hands a line with no rule to staff instead of making up a price", () => {
    expect(estimate.kind).toBe("needs-staff");
    expect(estimate.unpriced).toEqual([{ itemId: "ls", label: "long-sleeve shirt", reason: expect.stringContaining("not the style the rate card prices") }]);
    expect(estimate.subtotalLow).toBeNull();
    expect(estimate.tax.status).toBe("unknown");
    expect(estimate.reviewReasons.map((reason) => reason.code)).toContain("style-not-in-rate-card");
  });

  it("charges embroidery setup once and says that is an assumption", () => {
    expect(estimate.setup).toEqual({ amount: 50, basis: "one embroidery setup for the order" });
    expect(estimate.assumptions.join(" ")).toMatch(/owner has not said which applies/);
  });

  it("records the rules version, time and revision", () => {
    expect(estimate).toMatchObject({ rulesVersion: ORDER_RULES_VERSION, computedAt: NOW, basedOnRevision: mixed.pricingRevision });
  });
});

describe("rules", () => {
  it("prices a requested New Era hat by hand, not as the default cap", () => {
    const state = build([customer("m1", item("hat", { supply: "shop", category: "hats", style: "New Era 9FIFTY", quantity: 24, method: "embroidery" }))]);
    const estimate = priceOrder(state, OPTIONS);
    expect(estimate.lines).toEqual([]);
    expect(estimate.kind).toBe("needs-staff");
  });

  it("treats generic words as no style and real model names as a style", () => {
    expect(styleMatches("polo", "Port Authority K500 Silk Touch Polo")).toBe(true);
    expect(styleMatches("K500", "Port Authority K500 Silk Touch Polo")).toBe(true);
    expect(styleMatches("crewneck sweatshirt", "Gildan 18500 Heavy Blend Hoodie")).toBe(false);
  });

  it("does not price printed hats", () => {
    const state = build([customer("m1", item("hat", { supply: "shop", category: "hats", quantity: 24, method: "dtf" }))]);
    expect(priceOrder(state, OPTIONS).unpriced[0]?.reason).toMatch(/no rate-card price/);
  });

  it("uses quantity tiers", () => {
    const at = (quantity: number) => priceOrder(build([customer("m1", item("t", { supply: "shop", category: "tshirts", quantity, method: "dtf" }))]), OPTIONS).lines[0]?.perPieceLow;
    expect([at(11), at(12), at(144)]).toEqual([24, 18, 9.5]);
  });

  it("keeps a customer's sash at $40 flat and leaves a stole to the owner", () => {
    const state = build([
      customer("m1", [
        ...item("sash", { supply: "customer", ownItemKind: "sash", quantity: 3, method: "embroidery" }),
        ...item("stole", { supply: "customer", ownItemKind: "stole", quantity: 2, method: "embroidery" }),
      ]),
    ]);
    const estimate = priceOrder(state, OPTIONS);
    expect(estimate.lines.map((line) => [line.itemId, line.perPieceLow, line.basis])).toEqual([["sash", 40, "customer's sash, flat price"]]);
    expect(estimate.unpriced).toEqual([{ itemId: "stole", label: expect.any(String), reason: expect.stringContaining("priced by what goes on it") }]);
  });

  it("prices customer-supplied and shop-supplied lines in one order", () => {
    const state = build([
      customer("m1", [
        ...item("polos", { supply: "shop", category: "polos", quantity: 14, method: "embroidery", placements: ["left chest"] }),
        ...item("own", { supply: "customer", ownItemKind: "shirt", designSpot: "left-chest", quantity: 4, method: "embroidery", placements: ["left chest"] }),
      ]),
    ]);
    const estimate = priceOrder(state, OPTIONS);
    expect(estimate.lines.map((line) => [line.itemId, line.perPieceLow, line.basis])).toEqual([
      ["polos", 29, "polos, embroidery, 12+ tier"],
      ["own", 15, "customer's shirt, left-chest"],
    ]);
    expect(estimate.subtotalLow).toBe(14 * 29 + 4 * 15 + 50);
  });

  it("adds tax as an estimate and never shows unknown delivery as $0", () => {
    const base = build([customer("m1", item("t", { supply: "shop", category: "tshirts", quantity: 24, method: "dtf" }))]);
    const unknown = priceOrder(base, OPTIONS);
    expect(unknown.tax).toEqual({ status: "estimated", rate: 0.0875, low: 31.5, high: expect.any(Number) });
    expect(unknown.delivery).toEqual({ status: "unknown", note: "pickup or shipping not chosen yet" });
    const pickup = priceOrder(build([customer("m2", [{ op: "set-order", field: "fulfillment", value: "pickup" }])], base), OPTIONS);
    expect(pickup.delivery).toEqual({ status: "pickup" });
    const shipping = priceOrder(build([customer("m2", [{ op: "set-order", field: "fulfillment", value: "shipping" }])], base), OPTIONS);
    expect(shipping.delivery.status).toBe("unknown");
    expect(JSON.stringify(shipping.delivery)).not.toMatch(/"amount"|: ?0\b/);
  });

  it("applies the placeholder rush rate and flags it as unverified", () => {
    const state = build([
      customer("m1", [
        ...item("t", { supply: "shop", category: "tshirts", quantity: 24, method: "dtf" }),
        { op: "set-order", field: "deadline", value: readDeadline("by Dec 22", TODAY, "America/Los_Angeles") },
      ]),
    ]);
    const estimate = priceOrder(state, OPTIONS);
    expect(estimate.lines[0]).toMatchObject({ rushPercent: 25, perPieceLow: 18.75 });
    expect(estimate.reviewReasons.map((reason) => reason.detail).join(" ")).toMatch(/rush: placeholder/);
  });

  it("gives customer's own items needed within three days no automatic price", () => {
    const state = build([
      customer("m1", [
        ...item("own", { supply: "customer", ownItemKind: "shirt", designSpot: "left-chest", quantity: 4, method: "embroidery" }),
        { op: "set-order", field: "deadline", value: readDeadline("before Dec 23", TODAY, "America/Los_Angeles") },
      ]),
    ]);
    expect(priceOrder(state, OPTIONS).reviewReasons[0]?.code).toBe("own-items-rush");
  });

  it("is never final while automatic final pricing is off", () => {
    const state = build([
      customer("m1", [
        ...item("t", { supply: "shop", category: "tshirts", style: "Gildan 5000", color: "white", quantity: 12, sizes: { M: 6, L: 6 }, method: "dtf", placements: ["full front"] }),
        { op: "set-order", field: "fulfillment", value: "pickup" },
        { op: "set-order", field: "deadline", value: readDeadline("by Jan 15", TODAY, "America/Los_Angeles") },
      ]),
      customer("m2", [{ op: "confirm-summary" }]),
    ]);
    const estimate = priceOrder(state, { ...OPTIONS, artworkReviewed: true, timingConfirmed: true });
    expect(estimate.kind).toBe("indicative");
    expect(estimate.reviewReasons.map((reason) => reason.code)).toEqual(["unverified-rule"]);
  });

  it("goes stale when a price input changes", () => {
    const state = build([customer("m1", item("t", { supply: "shop", category: "tshirts", quantity: 24, method: "dtf" }))]);
    const estimate = priceOrder(state, OPTIONS);
    const changed = build([customer("m2", [{ op: "set-item", id: "t", field: "quantity", value: 48 }])], state);
    expect(isStale(state, estimate)).toBe(false);
    expect(isStale(changed, estimate)).toBe(true);
    // A color change does not change the price, so the estimate stays current.
    const recolored = build([customer("m3", [{ op: "set-item", id: "t", field: "color", value: "red" }])], state);
    expect(isStale(recolored, estimate)).toBe(false);
  });
});

describe("comparisons", () => {
  const tees = build([customer("m1", item("t", { supply: "shop", category: "tshirts", quantity: 24, placements: ["left chest"], ownItemKind: "shirt", designSpot: "left-chest" }))]);

  it("compares embroidery and DTF without making the customer choose", () => {
    const [embroidery, dtf] = compareScenarios(
      tees,
      [
        { label: "Embroidery", itemId: "t", changes: { method: "embroidery" } },
        { label: "DTF print", itemId: "t", changes: { method: "dtf" } },
      ],
      OPTIONS,
    );
    expect(embroidery).toMatchObject({ label: "Embroidery", estimate: { subtotalLow: 24 * 17 + 50 } });
    expect(dtf).toMatchObject({ label: "DTF print", estimate: { subtotalLow: 24 * 15, setup: null } });
    expect(tees.items[0]!.method.value).toBeNull();
  });

  it("compares we-supply with bring-your-own, and hands an uncovered scenario to staff", () => {
    const results = compareScenarios(
      tees,
      [
        { label: "We supply, embroidered", itemId: "t", changes: { method: "embroidery" } },
        { label: "Your shirts, embroidered", itemId: "t", changes: { method: "embroidery", supply: "customer" } },
        { label: "Your shirts, printed", itemId: "t", changes: { method: "dtf", supply: "customer" } },
      ],
      OPTIONS,
    );
    expect(results.map((result) => [result.label, result.estimate.kind, result.estimate.subtotalLow])).toEqual([
      ["We supply, embroidered", "indicative", 24 * 17 + 50],
      ["Your shirts, embroidered", "indicative", 24 * 15 + 50],
      ["Your shirts, printed", "needs-staff", null],
    ]);
  });

  it("compares quantities", () => {
    const [small, large] = compareScenarios(
      tees,
      [
        { label: "24 shirts", itemId: "t", changes: { method: "dtf" } },
        { label: "48 shirts", itemId: "t", changes: { method: "dtf", quantity: 48 } },
      ],
      OPTIONS,
    );
    expect(small?.estimate.lines[0]?.perPieceLow).toBe(15);
    expect(large?.estimate.lines[0]?.perPieceLow).toBe(12.5);
  });
});
