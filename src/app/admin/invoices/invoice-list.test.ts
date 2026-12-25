import { describe, expect, it, vi } from "vitest";

import type { ListedInvoice } from "@/server/list-search";

import { isFiltered, neededBy, paymentDue, readInvoiceQuery, readLimit, standing } from "./invoice-list";

vi.mock("server-only", () => ({}));

const TODAY = "2026-12-23";

/** A made-up invoice: only the fields the list reads. */
function invoice(overrides: Partial<ListedInvoice> = {}): ListedInvoice {
  return {
    status: "open",
    source: "manual",
    updated_at: "2026-12-22T20:00:00Z",
    customer_name: "Test Customer",
    customer_email: "test@example.com",
    items: [{ kind: "item", description: "caps", style: null, quantity: 12, unitCents: 1500, priceSource: "staff", fromEmail: false }],
    fulfillment: "pickup",
    tax_treatment: "none",
    tax_cents: null,
    due_days: 7,
    deadline: null,
    needs_review: false,
    email_kind: null,
    finalized_at: "2026-12-20T20:00:00Z",
    sent_at: null,
    paid_at: null,
    voided_at: null,
    link_texted: false,
    ...overrides,
  } as ListedInvoice;
}

describe("readInvoiceQuery", () => {
  it("falls back to the default view for anything it doesn't know", () => {
    expect(readInvoiceQuery({})).toEqual({ q: "", status: "all", date: "any", sort: "action" });
    expect(readInvoiceQuery({ q: " ortiz ", status: "nope", date: "late", sort: "value" })).toEqual({ q: "ortiz", status: "all", date: "late", sort: "value" });
    expect(isFiltered(readInvoiceQuery({ status: "paid" }))).toBe(false);
    expect(isFiltered(readInvoiceQuery({ date: "late" }))).toBe(true);
  });
  it("shows one page unless more is asked for, up to ten pages", () => {
    expect([readLimit(undefined, 200), readLimit("400", 200), readLimit("5", 200), readLimit("x", 200), readLimit("999999", 200)]).toEqual([200, 400, 200, 200, 2000]);
  });
});

describe("paymentDue", () => {
  it("counts the terms from the shop's day it was finalized", () => {
    expect(paymentDue({ finalized_at: "2026-12-20T20:00:00Z", due_days: 7 })).toBe("2026-12-27");
    // Still the evening of the 20th at the shop.
    expect(paymentDue({ finalized_at: "2026-12-21T05:00:00Z", due_days: 1 })).toBe("2026-12-21");
    expect(paymentDue({ finalized_at: null, due_days: 7 })).toBeNull();
  });
});

describe("standing", () => {
  it("says what a draft still needs", () => {
    expect(standing(invoice({ status: "draft", finalized_at: null }), TODAY)).toMatchObject({ step: "Ready to finalize", needsStaff: true, button: { label: "Review draft", path: "" } });
    expect(standing(invoice({ status: "draft", finalized_at: null, due_days: null, fulfillment: null, needs_review: true }), TODAY)).toMatchObject({ when: "Needs review", tone: "notice", step: "3 things to confirm", button: { label: "Finish draft" } });
  });
  it("asks for an unsent invoice to be sent, and waits once it was emailed or texted", () => {
    expect(standing(invoice(), TODAY)).toMatchObject({ when: "Finalized Dec 20, not sent, due Dec 27", step: "Send it to the customer", needsStaff: true });
    expect(standing(invoice({ sent_at: "2026-12-20T21:00:00Z" }), TODAY)).toMatchObject({ when: "Emailed Dec 20, due Dec 27", step: "Waiting for payment", needsStaff: false });
    expect(standing(invoice({ link_texted: true }), TODAY)).toMatchObject({ when: "Finalized Dec 20, link texted, due Dec 27", needsStaff: false });
  });
  it("flags a late payment only after its due day", () => {
    expect(standing(invoice({ sent_at: "2026-12-20T21:00:00Z" }), "2026-12-27")).toMatchObject({ when: "Emailed Dec 20, due today", tone: "quiet" });
    expect(standing(invoice(), "2026-12-28")).toMatchObject({ when: "Payment 1 day late", tone: "late", button: { label: "Text a reminder", path: "/remind" } });
  });
  it("leaves paid and void invoices alone", () => {
    expect(standing(invoice({ status: "paid", paid_at: "2025-12-19T20:00:00Z" }), TODAY)).toMatchObject({ when: "Paid Dec 19, 2025", step: "Nothing to do", needsStaff: false });
    expect(standing(invoice({ status: "void", voided_at: "2026-12-04T20:00:00Z" }), TODAY)).toMatchObject({ when: "Voided Dec 4", needsStaff: false });
  });
});

describe("neededBy", () => {
  it("keeps the customer's own words", () => {
    expect([neededBy("2026-12-24"), neededBy("next Friday"), neededBy(null)]).toEqual(["Thu, Dec 24", "next Friday", "Not given"]);
  });
});
