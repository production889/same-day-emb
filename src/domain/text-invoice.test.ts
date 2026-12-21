import { describe, expect, it } from "vitest";

import { checkTextOrder, conversationText, takeInvoiceCommand, type ConversationLine, type RawTextOrder } from "./text-invoice";

const line = (from: ConversationLine["from"], body: string): ConversationLine => ({ from, body, at: "2026-12-21T10:00:00.000Z", pictures: 0 });
const item = (extra: Partial<RawTextOrder["items"][number]> = {}) => ({ description: "Black hats", style: null, quantity: 24, sizeCounts: [], priceEach: "$12", ...extra });
const raw = (extra: Partial<RawTextOrder> = {}): RawTextOrder => ({
  items: [item()], setupFee: null, shipping: null, discount: null, decoration: null, deadline: null, fulfillment: "unknown", customerName: null, customerEmail: null, ...extra,
});

describe("takeInvoiceCommand", () => {
  it("takes @invoice out wherever it is", () => {
    expect(takeInvoiceCommand("Yes we will create you an invoice @invoice")).toEqual({ body: "Yes we will create you an invoice", invoice: true });
    expect(takeInvoiceCommand("@Invoice")).toEqual({ body: "", invoice: true });
    expect(takeInvoiceCommand("Sounds good @invoice, thanks\nSame Day")).toEqual({ body: "Sounds good, thanks\nSame Day", invoice: true });
  });
  it("leaves other text alone", () => {
    for (const body of ["Your invoice  is ready", "Email me@invoice.com", "See @invoice.com", "@invoiced"]) expect(takeInvoiceCommand(body)).toEqual({ body, invoice: false });
  });
});

describe("checkTextOrder", () => {
  const price = (from: ConversationLine["from"], body: string, priceEach = "$12") => checkTextOrder(raw({ items: [item({ priceEach })] }), [line("customer", "24 black hats"), line(from, body)]).items[0]?.unitCents;

  it("takes a price only from the shop's own words", () => {
    expect(price("team", "They are $12 each")).toBe(1200);
    expect(price("note", "charge 12/hat")).toBe(1200);
    expect(price("team", "12.50 works", "12.50")).toBe(1250);
    expect(price("customer", "Can you do $12?")).toBeNull();
    expect(price("auto", "Starting at $12 each")).toBeNull();
  });
  it("does not take a bare number, or part of another amount, as a price", () => {
    expect(price("team", "We have 12 pieces ready by 12")).toBeNull();
    expect(price("team", "Total is $12.75 or $1,200")).toBeNull();
    expect(price("team", "$120 for all")).toBeNull();
  });
  it("leaves a quantity nobody wrote for staff to fill in", () => {
    const quantity = (body: string, extra: Partial<RawTextOrder["items"][number]>) => checkTextOrder(raw({ items: [item(extra)] }), [line("customer", body)]).items[0]?.quantity;
    expect(quantity("some hats", { quantity: 24 })).toBe(0);
    expect(quantity("two dozen hats", { quantity: 24 })).toBe(24);
    expect(quantity("a dozen hats", { quantity: 12 })).toBe(12);
    expect(quantity("5 small, 10 medium", { quantity: 15, sizeCounts: [5, 10] })).toBe(15);
    expect(quantity("5 small, 10 medium", { quantity: 20, sizeCounts: [5, 15] })).toBe(0);
  });
  it("keeps setup, and drops details nobody wrote", () => {
    const lines = [line("customer", "I'm Dana, dana@shop.test. 24 Richardson 112 by Friday, I'll pick up"), line("team", "$12 each plus $50 setup")];
    const order = checkTextOrder(raw({ items: [item({ style: "Richardson 112" })], setupFee: "$50", shipping: "$15", deadline: "by Friday", fulfillment: "pickup", customerName: "Dana", customerEmail: "Dana@shop.test" }), lines);
    expect(order.items.map((entry) => [entry.kind, entry.unitCents, entry.style])).toEqual([["item", 1200, "Richardson 112"], ["setup", 5000, null]]);
    expect(order).toMatchObject({ deadline: "by Friday", fulfillment: "pickup", customerName: "Dana", customerEmail: "dana@shop.test" });
    expect(checkTextOrder(raw({ deadline: "by Monday", fulfillment: "shipping", customerName: "Sam", customerEmail: "sam@x.test" }), lines)).toMatchObject({ deadline: null, fulfillment: null, customerName: null, customerEmail: null });
  });
});

it("conversationText keeps the newest lines", () => {
  const text = conversationText([line("customer", "old".repeat(40)), line("team", "newest")], 80);
  expect(text).toContain("SHOP STAFF: newest");
  expect(text).not.toContain("old");
});
