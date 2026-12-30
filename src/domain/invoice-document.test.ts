import { describe, expect, it } from "vitest";

import { invoiceDocument, invoiceNumber, type DocumentSource } from "./invoice-document";

export const sampleSource = (fields: Partial<DocumentSource> = {}): DocumentSource => ({
  number: "380",
  stripe_number: null,
  status: "open",
  created_at: "2026-12-23T18:00:00Z",
  finalized_at: "2026-12-23T19:00:00Z",
  due_days: 1,
  items: [
    { kind: "item", description: "Orange work shirts, logo on the left chest and full back", style: "Gildan 5000", size: "M - 30", quantity: 30, unitCents: 1450, priceSource: "staff", fromEmail: false },
    { kind: "item", description: "Orange work shirts, 2XL", style: "Gildan 5000", quantity: 10, unitCents: 2500, priceSource: "staff", fromEmail: false },
    { kind: "discount", description: "Repeat customer", style: null, quantity: 1, unitCents: 500, priceSource: "staff", fromEmail: false },
  ],
  tax_treatment: "added",
  tax_cents: 5440,
  total_cents: 73440,
  amount_paid_cents: null,
  payment_terms: "full",
  notes: "Pickup at the shop.",
  customer_name: "Joseph Noriega",
  customer_company: "Noriega Pipeline",
  customer_email: "joseph@example.test",
  customer_phone: "+19095550123",
  customer_address_line1: null,
  customer_address_line2: null,
  customer_city: "Fontana",
  customer_state: "CA",
  customer_postal_code: "92335",
  ...fields,
});

describe("the customer's invoice document", () => {
  it("repeats the invoice's own prices and works out what is still owed", () => {
    const document = invoiceDocument(sampleSource());
    expect(document.number).toBe("INV0380");
    expect(document.date).toBe("Dec 23, 2026");
    expect(document.due).toBe("Dec 24, 2026");
    expect(document.billTo).toEqual({ name: "Joseph Noriega (Noriega Pipeline)", lines: ["Fontana, CA 92335", "909-555-0123", "joseph@example.test"] });
    expect(document.rows.map((row) => row.amountCents)).toEqual([43500, 25000, -500]);
    expect(document.rows[0]?.details).toEqual(["Style: Gildan 5000", "Sizes: M - 30"]);
    expect(document).toMatchObject({ subtotalCents: 68500, discountCents: 500, taxCents: 5440, totalCents: 73440, paidCents: 0, balanceCents: 73440, terms: "Paid in full" });
  });

  it("owes nothing once paid, and uses Stripe's number when there is one", () => {
    const document = invoiceDocument(sampleSource({ status: "paid", amount_paid_cents: 73440, stripe_number: "ABC-0001" }));
    expect(document).toMatchObject({ number: "ABC-0001", paidCents: 73440, balanceCents: 0 });
    expect(invoiceNumber({ number: "12345", stripe_number: null })).toBe("INV12345");
  });

  it("is due on receipt when no due date was set", () => {
    expect(invoiceDocument(sampleSource({ due_days: null })).due).toBe("On receipt");
  });
});

describe("shirt color and total pieces", () => {
  const item = (quantity: number, shirtColor: string | null = null) => ({ kind: "item" as const, description: "tees", style: null, quantity, unitCents: 1000, priceSource: "staff" as const, fromEmail: false, shirtColor });

  it("adds up the pieces of the item lines only", async () => {
    const { totalPieces } = await import("./invoice");
    expect(totalPieces([item(24), item(12), { ...item(1), kind: "setup" as const }, { ...item(1), kind: "shipping" as const }])).toBe(36);
    expect(totalPieces([])).toBe(0);
  });

  it("knows the basic shirt colors only", async () => {
    const { isShirtColor } = await import("./invoice");
    expect(isShirtColor("Navy")).toBe(true);
    expect(isShirtColor("navy")).toBe(false);
    expect(isShirtColor("Heather teal")).toBe(false);
    expect(isShirtColor(null)).toBe(false);
  });

  it("prints the shirt color on the line and the pieces on the invoice", () => {
    const document = invoiceDocument(sampleSource({ items: [item(24, "Navy"), item(6)] }));
    expect(document.rows[0]?.details).toContain("Shirt color: Navy");
    expect(document.rows[1]?.details.some((detail) => detail.startsWith("Shirt color"))).toBe(false);
    expect(document.pieces).toBe(30);
  });
});
