import { describe, expect, it } from "vitest";

import { canFinalize, checkReading, mergeEmailItems, parseDollars, problems, salesTaxCents, stripeLineDescription, totals, type InvoiceDraft, type InvoiceItem } from "./invoice";

const item = (over: Partial<InvoiceItem> = {}): InvoiceItem => ({
  kind: "item",
  description: "black hats",
  style: "Richardson 112",
  quantity: 80,
  unitCents: 1425,
  priceSource: "staff",
  fromEmail: false,
  ...over,
});

const ready = (over: Partial<InvoiceDraft> = {}): InvoiceDraft => ({
  status: "draft",
  source: "manual",
  customerName: "Dana Whitfield",
  customerEmail: "dana@example.test",
  items: [item()],
  fulfillment: "pickup",
  taxTreatment: "none",
  taxCents: null,
  dueDays: 7,
  deadline: null,
  needsReview: false,
  emailKind: null,
  ...over,
});

const blockers = (draft: InvoiceDraft) => problems(draft).filter((problem) => problem.blocking).map((problem) => problem.text);

describe("totals", () => {
  it("adds lines, takes off the discount and adds staff-entered tax, in whole cents", () => {
    const sum = totals({
      items: [item({ quantity: 24, unitCents: 1850 }), item({ kind: "setup", description: "Setup fee", quantity: 1, unitCents: 3000 }), item({ kind: "discount", description: "Discount", quantity: 1, unitCents: 2000 })],
      taxTreatment: "added",
      taxCents: 1234,
    });
    expect(sum).toEqual({ subtotalCents: 47400, discountCents: 2000, taxCents: 1234, totalCents: 46634 });
  });

  it("has no total while any price is missing", () => {
    expect(totals({ items: [item(), item({ unitCents: null })], taxTreatment: "none", taxCents: null }).totalCents).toBeNull();
  });

  it("ignores a tax amount unless tax is set to be added", () => {
    expect(totals({ items: [item({ quantity: 1, unitCents: 1000 })], taxTreatment: "none", taxCents: 500 }).totalCents).toBe(1000);
  });
});

describe("what blocks finalizing", () => {
  it("lets a complete draft through", () => {
    expect(blockers(ready())).toEqual([]);
    expect(canFinalize(ready())).toBe(true);
  });

  it("blocks a missing price and never treats it as zero", () => {
    const draft = ready({ items: [item({ unitCents: null, priceSource: null })] });
    expect(blockers(draft).join(" ")).toContain("Confirm the price for 80 black hats");
    expect(canFinalize(draft)).toBe(false);
  });

  it("blocks an email line whose style nobody confirmed", () => {
    expect(blockers(ready({ source: "email", items: [item({ fromEmail: true, style: null })] })).join(" ")).toContain("Confirm the style for 80 black hats");
  });

  it("does not ask for a style on a line staff typed themselves", () => {
    expect(blockers(ready({ items: [item({ style: null })] }))).toEqual([]);
  });

  it("blocks when tax treatment, pickup or shipping, or the due date is not chosen", () => {
    expect(blockers(ready({ taxTreatment: null, fulfillment: null, dueDays: null }))).toHaveLength(3);
  });

  it("blocks tax marked as added with no amount", () => {
    expect(blockers(ready({ taxTreatment: "added", taxCents: null }))).toHaveLength(1);
  });

  it("blocks an email draft until a person has reviewed it, and says more for a quote request", () => {
    expect(canFinalize(ready({ source: "email", needsReview: true, emailKind: "order" }))).toBe(false);
    expect(blockers(ready({ source: "email", needsReview: true, emailKind: "quote-request" })).join(" ")).toContain("did not clearly place an order");
  });

  it("only a draft can be finalized", () => {
    expect(canFinalize(ready({ status: "open" }))).toBe(false);
  });

  it("notes a missing deadline on an email draft without blocking", () => {
    const list = problems(ready({ source: "email" }));
    expect(list.some((problem) => !problem.blocking && problem.text.includes("deadline"))).toBe(true);
    expect(list.every((problem) => !problem.blocking)).toBe(true);
  });
});

describe("parseDollars", () => {
  it("reads plain amounts", () => {
    expect(parseDollars("12.50")).toBe(1250);
    expect(parseDollars("$1,200")).toBe(120000);
    expect(parseDollars("0.07")).toBe(7);
  });

  it("refuses anything else", () => {
    for (const bad of ["", "abc", "-5", "12.345", "1e3", "12 dollars"]) expect(parseDollars(bad)).toBeNull();
  });
});

describe("folding a follow-up email into a draft", () => {
  const drafted = [item({ fromEmail: true, quantity: 80, unitCents: 1425, style: "Richardson 112" })];

  it("updates the quantity and keeps the price and style staff entered", () => {
    const merged = mergeEmailItems(drafted, [{ description: "black hats", quantity: 100 }]);
    expect(merged.changed).toBe(true);
    expect(merged.items).toHaveLength(1);
    expect(merged.items[0]).toMatchObject({ quantity: 100, unitCents: 1425, style: "Richardson 112" });
  });

  it("matches a shorter description to the same line instead of adding one", () => {
    expect(mergeEmailItems(drafted, [{ description: "hats", quantity: 100 }]).items).toHaveLength(1);
  });

  it("adds a new product with no price and no style", () => {
    const merged = mergeEmailItems(drafted, [{ description: "navy polos", quantity: 12 }]);
    expect(merged.items[1]).toMatchObject({ description: "navy polos", quantity: 12, unitCents: null, style: null, fromEmail: true });
  });

  it("never removes a line by itself", () => {
    expect(mergeEmailItems(drafted, []).items).toHaveLength(1);
  });
});

describe("checking a reading against the email", () => {
  const email = "Hi, we need 80 black hats with our standard white logo by next Friday. You made them before. We will pick up.";
  const raw = { kind: "repeat-order", items: [{ description: "black hats", quantity: 80 }], decoration: "standard white logo", deadline: "by next Friday", fulfillment: "pickup", saysRepeat: true };

  it("keeps what the email says", () => {
    expect(checkReading(raw, email)).toEqual({ kind: "repeat-order", items: [{ description: "black hats", quantity: 80 }], decoration: "standard white logo", deadline: "by next Friday", fulfillment: "pickup" });
  });

  it("drops a quantity that is not in the email", () => {
    expect(checkReading({ ...raw, items: [{ description: "black hats", quantity: 800 }] }, email).items).toEqual([]);
  });

  it("drops a deadline that is not the customer's own words", () => {
    expect(checkReading({ ...raw, deadline: "December 11" }, email).deadline).toBeNull();
  });

  it("drops pickup or shipping the email never mentions", () => {
    expect(checkReading({ ...raw, fulfillment: "shipping" }, email).fulfillment).toBeNull();
  });

  it("drops any line or note that carries a price", () => {
    const reading = checkReading({ ...raw, items: [{ description: "black hats at $1.00", quantity: 80 }], decoration: "logo, price $1" }, email);
    expect(reading.items).toEqual([]);
    expect(reading.decoration).toBeNull();
  });

  it("treats an unknown kind as not sure", () => {
    expect(checkReading({ ...raw, kind: "approve-and-send" }, email).kind).toBe("other");
  });
});

describe("the line text sent to Stripe", () => {
  it("spells out quantity, style and price each", () => {
    expect(stripeLineDescription(item())).toBe("80 × black hats (Richardson 112) at $14.25 each");
  });

  it("is just the name for a fee", () => {
    expect(stripeLineDescription(item({ kind: "setup", description: "Setup fee", style: null, quantity: 1 }))).toBe("Setup fee");
  });

  it("adds the size, thread color and a customer-supplied mark", () => {
    expect(stripeLineDescription(item({ style: null, size: "L", threadColor: "Red", customerSupplied: true }))).toBe(
      "80 × black hats (size L, Red thread, customer supplied) at $14.25 each",
    );
  });
});

describe("sales tax on a draft", () => {
  it("taxes the items and setup fee less the discount, not shipping, rounding a half cent up", () => {
    const items = [
      item({ quantity: 10, unitCents: 1000 }),
      item({ kind: "setup", description: "Setup fee", quantity: 1, unitCents: 5000 }),
      item({ kind: "shipping", description: "Shipping", quantity: 1, unitCents: 2000 }),
      item({ kind: "discount", description: "Discount", quantity: 1, unitCents: 2000 }),
    ];
    // (10000 + 5000 - 2000) x 8.75% = 1137.5, charged as 1138.
    expect(salesTaxCents(items, 0.0875)).toBe(1138);
  });

  it("is unknown while a price is missing, and never below zero", () => {
    expect(salesTaxCents([item({ unitCents: null })], 0.0875)).toBeNull();
    expect(salesTaxCents([item({ quantity: 1, unitCents: 100 }), item({ kind: "discount", quantity: 1, unitCents: 500 })], 0.0875)).toBe(0);
  });

  it("asks for paid in full or deposit when it was never chosen", () => {
    expect(problems(ready({ paymentTerms: null })).some((problem) => problem.blocking && problem.text.includes("deposit"))).toBe(true);
  });
});
