import { describe, expect, it } from "vitest";

import {
  applyChange,
  currentOf,
  emptyOrder,
  findConflicts,
  fromLegacyQuote,
  itemizedSummary,
  mayAsk,
  openQuestions,
  parseSizeBreakdown,
  readyForQuote,
  totalPieces,
  type ChangeEvent,
  type OrderState,
} from "./order-state";

/** Applies events in order and fails the test on any refusal. Synthetic data only. */
function build(events: ChangeEvent[], start: OrderState = emptyOrder()): OrderState {
  return events.reduce((state, event) => {
    const result = applyChange(state, event);
    if (!result.ok) throw new Error(result.error);
    return result.state;
  }, start);
}

const customer = (eventId: string, operations: ChangeEvent["operations"]): ChangeEvent => ({ eventId, source: "customer", operations });

describe("correcting four hoodie/sweatpant sets to eight pieces", () => {
  const first = build([
    customer("m1", [
      { op: "add-item", id: "sets" },
      { op: "set-item", id: "sets", field: "style", value: "hoodie and sweatpant set", said: "4 hoodie/sweatpant sets" },
      { op: "set-item", id: "sets", field: "quantity", value: 4, said: "4 hoodie/sweatpant sets" },
    ]),
  ]);
  const previewOfSets = { basedOnRevision: first.items[0]!.revision, itemId: "sets", url: "/preview/1" };
  const estimateBefore = { basedOnRevision: first.pricingRevision };

  const corrected = build(
    [
      customer("m2", [
        { op: "remove-item", id: "sets" },
        { op: "add-item", id: "hoodies" },
        { op: "set-item", id: "hoodies", field: "category", value: "hoodies" },
        { op: "set-item", id: "hoodies", field: "color", value: "black", said: "black hoodies" },
        { op: "set-item", id: "hoodies", field: "quantity", value: 4 },
        { op: "set-item", id: "hoodies", field: "sizes", value: { S: 1, M: 2, L: 1 }, said: "1 S, 2 M, 1 L" },
        { op: "add-item", id: "pants" },
        { op: "set-item", id: "pants", field: "category", value: "other" },
        { op: "set-item", id: "pants", field: "style", value: "sweatpants" },
        { op: "set-item", id: "pants", field: "color", value: "heather grey" },
        { op: "set-item", id: "pants", field: "quantity", value: 4 },
        { op: "set-item", id: "pants", field: "sizes", value: { S: 1, M: 2, L: 1 } },
      ]),
    ],
    first,
  );

  it("agrees on eight pieces everywhere", () => {
    expect(totalPieces(corrected)).toBe(8);
    expect(itemizedSummary(corrected)).toEqual(["4 black hoodies (sizes: 1 S, 2 M, 1 L)", "4 heather grey sweatpants (sizes: 1 S, 2 M, 1 L)"]);
    expect(findConflicts(corrected)).toEqual([]);
  });

  it("makes the earlier preview and estimate stale, so the old one cannot win", () => {
    expect(corrected.pricingRevision).toBeGreaterThan(estimateBefore.basedOnRevision);
    const hoodiePreview = { basedOnRevision: corrected.items[0]!.revision, itemId: "hoodies", url: "/preview/2" };
    expect(currentOf(corrected, [previewOfSets, hoodiePreview])?.url).toBe("/preview/2");
    expect(currentOf(corrected, [previewOfSets])).toBeNull();
  });

  it("flags sizes that add up to more than the quantity", () => {
    const wrong = build([customer("m3", [{ op: "set-item", id: "hoodies", field: "sizes", value: { S: 2, M: 2, L: 1 } }])], corrected);
    expect(findConflicts(wrong)).toEqual([{ itemId: "hoodies", kind: "sizes-exceed-quantity", detail: "sizes add up to 5 but the quantity is 4" }]);
  });
});

describe("mixed methods and supply sources stay on their own lines", () => {
  it("keeps embroidery on polos and hats and DTF on long sleeves", () => {
    const state = build([
      customer("m1", [
        { op: "add-item", id: "polos" },
        { op: "set-item", id: "polos", field: "category", value: "polos" },
        { op: "set-item", id: "polos", field: "quantity", value: 2 },
        { op: "set-item", id: "polos", field: "method", value: "embroidery" },
        { op: "add-item", id: "ls" },
        { op: "set-item", id: "ls", field: "category", value: "tshirts" },
        { op: "set-item", id: "ls", field: "style", value: "long-sleeve shirt" },
        { op: "set-item", id: "ls", field: "quantity", value: 2 },
        { op: "set-item", id: "ls", field: "method", value: "dtf" },
        { op: "add-item", id: "hats" },
        { op: "set-item", id: "hats", field: "category", value: "hats" },
        { op: "set-item", id: "hats", field: "quantity", value: 5 },
        { op: "set-item", id: "hats", field: "method", value: "embroidery" },
      ]),
    ]);
    expect(itemizedSummary(state)).toEqual(["2 polos - embroidery", "2 long-sleeve shirt - DTF print", "5 hats - embroidery"]);
  });

  it("does not call 14 shop polos and 4 customer shirts 18 polos", () => {
    const state = build([
      customer("m1", [
        { op: "add-item", id: "polos" },
        { op: "set-item", id: "polos", field: "supply", value: "shop" },
        { op: "set-item", id: "polos", field: "category", value: "polos" },
        { op: "set-item", id: "polos", field: "quantity", value: 14 },
        { op: "add-item", id: "own" },
        { op: "set-item", id: "own", field: "supply", value: "customer" },
        { op: "set-item", id: "own", field: "ownItemKind", value: "shirt" },
        { op: "set-item", id: "own", field: "style", value: "shirts" },
        { op: "set-item", id: "own", field: "quantity", value: 4 },
      ]),
    ]);
    const summary = itemizedSummary(state);
    expect(summary).toEqual(["14 polos (we supply)", "4 shirts (customer's own)"]);
    expect(summary.join(" ")).not.toMatch(/18 polos/);
    expect(totalPieces(state)).toBe(18);
  });
});

describe("defaults are assumptions, never selections", () => {
  const hat = build([
    customer("m1", [
      { op: "add-item", id: "hat" },
      { op: "set-item", id: "hat", field: "supply", value: "shop" },
      { op: "set-item", id: "hat", field: "category", value: "hats" },
      { op: "set-item", id: "hat", field: "style", value: "New Era 9FIFTY", said: "New Era snapbacks" },
    ]),
  ]);

  it("keeps a requested New Era hat when a default style is offered", () => {
    const after = build([{ eventId: "d1", source: "default", operations: [{ op: "set-item", id: "hat", field: "style", value: "Richardson 112 Trucker Cap" }] }], hat);
    expect(after.items[0]!.style).toMatchObject({ value: "New Era 9FIFTY", source: "customer", said: "New Era snapbacks" });
  });

  it("refuses to confirm a default", () => {
    const result = applyChange(hat, { eventId: "d2", source: "default", operations: [{ op: "set-item", id: "hat", field: "color", value: "black", confirm: true }] });
    expect(result.ok).toBe(false);
  });

  it("fills a gap with a default but still asks for it", () => {
    const after = build([{ eventId: "d3", source: "default", operations: [{ op: "set-item", id: "hat", field: "color", value: "black" }] }], hat);
    expect(after.items[0]!.color).toMatchObject({ value: "black", status: "proposed", source: "default" });
    expect(openQuestions(after)).toContainEqual({ itemId: "hat", field: "color" });
  });

  it("keeps a crewneck a crewneck until the customer picks another style", () => {
    const crew = build([
      customer("m1", [
        { op: "add-item", id: "crew" },
        { op: "set-item", id: "crew", field: "category", value: "hoodies" },
        { op: "set-item", id: "crew", field: "style", value: "crewneck sweatshirt" },
      ]),
      { eventId: "d1", source: "default", operations: [{ op: "set-item", id: "crew", field: "style", value: "Gildan 18500 Heavy Blend Hoodie" }] },
    ]);
    expect(crew.items[0]!.style.value).toBe("crewneck sweatshirt");
    const picked = build([customer("m2", [{ op: "set-item", id: "crew", field: "style", value: "Gildan 18500 Heavy Blend Hoodie", said: "ok the hoodie instead", confirm: true }])], crew);
    expect(picked.items[0]!.style).toMatchObject({ value: "Gildan 18500 Heavy Blend Hoodie", status: "confirmed" });
  });

  it("does not let the assistant's reading replace what staff set", () => {
    const staffSet = build([{ eventId: "s1", source: "staff", operations: [{ op: "set-item", id: "hat", field: "quantity", value: 24 }] }], hat);
    const result = applyChange(staffSet, { eventId: "a1", source: "assistant", operations: [{ op: "set-item", id: "hat", field: "quantity", value: 12 }] });
    expect(result.ok).toBe(false);
  });
});

describe("events", () => {
  const base = build([customer("m1", [{ op: "add-item", id: "tees" }, { op: "set-item", id: "tees", field: "quantity", value: 20 }])]);

  it("applies a duplicate delivery once", () => {
    const event = customer("m2", [{ op: "set-item", id: "tees", field: "color", value: "navy" }]);
    const once = build([event], base);
    const twice = applyChange(once, event);
    expect(twice).toMatchObject({ ok: true, duplicate: true });
    expect(twice.state.revision).toBe(once.revision);
  });

  it("refuses a change made against an older revision instead of overwriting the newer one", () => {
    const seen = base.revision;
    const first = applyChange(base, { ...customer("m2", [{ op: "set-item", id: "tees", field: "quantity", value: 30 }]), expectedRevision: seen });
    expect(first.ok).toBe(true);
    const second = applyChange(first.state, { ...customer("m3", [{ op: "set-item", id: "tees", field: "quantity", value: 25 }]), expectedRevision: seen });
    expect(second.ok).toBe(false);
    expect(second.state.items[0]!.quantity.value).toBe(30);
  });

  it("is all or nothing", () => {
    const result = applyChange(base, customer("m2", [{ op: "set-item", id: "tees", field: "color", value: "red" }, { op: "set-item", id: "tees", field: "quantity", value: -3 }]));
    expect(result.ok).toBe(false);
    expect(result.state).toBe(base);
  });

  it("marks a changed value as corrected and keeps the latest words", () => {
    const state = build([customer("m2", [{ op: "set-item", id: "tees", field: "quantity", value: 24, said: "actually make it 24" }])], base);
    expect(state.items[0]!.quantity).toMatchObject({ value: 24, status: "corrected", said: "actually make it 24" });
  });
});

describe("questions", () => {
  it("does not ask again for details given in two quick messages", () => {
    const state = build([
      customer("m1", [{ op: "add-item", id: "tees" }, { op: "set-item", id: "tees", field: "quantity", value: 40 }]),
      customer("m2", [{ op: "set-item", id: "tees", field: "method", value: "dtf" }]),
    ]);
    expect(mayAsk(state, { itemId: "tees", field: "quantity" })).toBe(false);
    expect(mayAsk(state, { itemId: "tees", field: "method" })).toBe(false);
  });

  it("asks for a ZIP only when shipping", () => {
    const pickup = build([customer("m1", [{ op: "set-order", field: "fulfillment", value: "pickup" }])]);
    expect(openQuestions(pickup).some((question) => question.field === "destinationZip")).toBe(false);
    const shipping = build([customer("m2", [{ op: "set-order", field: "fulfillment", value: "shipping" }])], pickup);
    expect(openQuestions(shipping).some((question) => question.field === "destinationZip")).toBe(true);
  });

  it("needs a fresh confirmation after any change to a confirmed summary", () => {
    const complete = build([
      customer("m1", [
        { op: "add-item", id: "tees" },
        { op: "set-item", id: "tees", field: "supply", value: "shop" },
        { op: "set-item", id: "tees", field: "category", value: "tshirts" },
        { op: "set-item", id: "tees", field: "style", value: "Gildan 5000" },
        { op: "set-item", id: "tees", field: "color", value: "white" },
        { op: "set-item", id: "tees", field: "quantity", value: 12 },
        { op: "set-item", id: "tees", field: "sizes", value: { M: 6, L: 6 } },
        { op: "set-item", id: "tees", field: "method", value: "dtf" },
        { op: "set-item", id: "tees", field: "placements", value: ["full front"] },
        { op: "set-order", field: "fulfillment", value: "pickup" },
        { op: "set-order", field: "deadline", value: { said: "by Jan 9", kind: "by", namedDate: "2027-01-09", boundary: "inclusive", latestAcceptable: "2027-01-09", firmness: "unknown", backup: null, timeZone: "America/Los_Angeles", timeZoneStated: false, clarify: [] } },
      ]),
      customer("m2", [{ op: "confirm-summary" }]),
    ]);
    expect(readyForQuote(complete)).toBe(true);
    const changed = build([customer("m3", [{ op: "set-item", id: "tees", field: "color", value: "black" }])], complete);
    expect(readyForQuote(changed)).toBe(false);
  });
});

describe("older quotes", () => {
  it("reads size text it understands", () => {
    expect(parseSizeBreakdown("10 S, 20 M, 2 XL")).toEqual({ S: 10, M: 20, XL: 2 });
    expect(parseSizeBreakdown("S:3 / M:4")).toEqual({ S: 3, M: 4 });
    expect(parseSizeBreakdown("6 x XL, 2 2XL")).toEqual({ XL: 6, "2XL": 2 });
    expect(parseSizeBreakdown("mostly large, not sure")).toBeNull();
  });

  it("turns a single-item row into one unconfirmed line", () => {
    const state = fromLegacyQuote({ product: "Polos", product_category: "polos", garment_color: "navy", quantity: 12, size_breakdown: "mostly L", decoration_method: "embroidery", placement: "left chest", garment_source: "we-supply", destination_zip: "90012", line_items: null });
    const item = state.items[0]!;
    expect(item.supply.value).toBe("shop");
    expect(item.quantity).toMatchObject({ value: 12, source: "legacy", status: "proposed" });
    expect(item.sizes).toMatchObject({ value: null, said: "mostly L" });
    expect(state.summaryConfirmedRevision).toBeNull();
  });

  it("keeps each line of a multi-item row", () => {
    const state = fromLegacyQuote({ product: "Polos and hats", product_category: null, garment_color: null, quantity: 17, size_breakdown: null, decoration_method: null, placement: null, garment_source: null, destination_zip: null, line_items: [{ description: "Polos", color: "navy", quantity: 12 }, { description: "Hats", color: null, quantity: 5 }] });
    expect(state.items.map((item) => item.quantity.value)).toEqual([12, 5]);
    expect(totalPieces(state)).toBe(17);
  });
});
