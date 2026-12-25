import { describe, expect, it, vi } from "vitest";

import { problems, totals, type InvoiceDraft, type InvoiceItem } from "@/domain/invoice";
import type { InvoiceRow } from "@/server/invoice-db";

import { draftFields, isChanged, problemPlace, readDraft, readItems, savedRows } from "./draft-form";

vi.mock("server-only", () => ({}));

const hats: InvoiceItem = { kind: "item", description: "black hats", style: null, quantity: 80, unitCents: null, priceSource: null, fromEmail: true };
const setup: InvoiceItem = { kind: "setup", description: "Setup fee", style: null, quantity: 1, unitCents: 3000, priceSource: "staff", fromEmail: false };

const saved: InvoiceDraft = {
  status: "draft",
  source: "email",
  customerName: "Test Customer",
  customerEmail: "test@example.com",
  items: [hats, setup],
  fulfillment: null,
  taxTreatment: null,
  taxCents: null,
  dueDays: null,
  deadline: "by next Friday",
  needsReview: false,
  emailKind: "order",
};
const row = {
  source: "email",
  items: saved.items,
  fulfillment: null,
  deadline: "by next Friday",
  customer_id: "c1",
  customer_name: "Test Customer",
  customer_email: "test@example.com",
  tax_treatment: null,
  tax_cents: null,
  due_days: null,
  notes: "Line one\nLine two",
} as InvoiceRow;
const fields = draftFields(row);

/** The form as the browser sends it, with some fields typed over. */
function form(typed: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries({ ...fields, from_0: "email", desc_1: "", style_1: "", qty_1: "", price_1: "", from_1: "staff", ...typed })) data.set(name, value);
  return data;
}
const read = (typed: Record<string, string> = {}) => readDraft(form(typed), saved, "c1", { c2: { name: "Someone Else", email: null } });

describe("the draft form", () => {
  it("reads an untouched form back as the saved draft", () => {
    expect(read().draft).toEqual(saved);
    expect(isChanged(form(), fields, saved)).toBe(false);
  });

  it("counts only edits that saving would keep", () => {
    expect(isChanged(form({ notes: "Line one\r\nLine two", setupFee: "30", style_1: "left over" }), fields, saved)).toBe(false);
    expect(isChanged(form({ price_0: "14.25" }), fields, saved)).toBe(true);
    expect(isChanged(form({ price_0: "abc" }), fields, saved)).toBe(true);
    expect(isChanged(form({ dueDays: "7" }), fields, saved)).toBe(true);
  });

  it("never fills in a price, and works out the total from what is typed", () => {
    expect(totals(read().draft).totalCents).toBeNull();
    expect(totals(read({ price_0: "14.25", taxTreatment: "added", taxAmount: "10" }).draft).totalCents).toBe(80 * 1425 + 3000 + 1000);
  });

  it("reports amounts that can't be saved, by field", () => {
    expect(read({ price_0: "about 14", discount: "x", addressZip: "9" }).mistakes.map((mistake) => mistake.field)).toEqual(["addressZip", "price_0", "discount"]);
    expect(readItems(form({ desc_1: "", qty_1: "5" })).mistakes).toEqual([{ field: "desc_1", text: "Line 2 needs a description." }]);
  });

  it("uses the details of a customer picked from the list", () => {
    expect(read({ customerId: "c2" }).draft).toMatchObject({ customerName: "Someone Else", customerEmail: null });
    expect(read({ customerId: "new", customerName: "New Person" }).draft.customerName).toBe("New Person");
  });

  it("points each problem at the field that fixes it, also when a blank row is in between", () => {
    const places = problems(saved).map((problem) => problemPlace(problem, savedRows(saved.items), false).field);
    expect(places).toEqual(["price_0", "style_0", "fulfillment", "taxTreatment", "dueDays"]);
    const moved = read({ desc_0: "", style_0: "", qty_0: "", price_0: "", desc_1: "tees", qty_1: "5", from_1: "staff" });
    expect(problems(moved.draft).map((problem) => problemPlace(problem, moved.rows, false).field)).toContain("price_1");
  });

  it("points to the section when a quote's lines can't be edited here", () => {
    expect(problemPlace({ field: "price", item: 0 }, [0], true)).toEqual({ section: "items", field: null });
  });
});
