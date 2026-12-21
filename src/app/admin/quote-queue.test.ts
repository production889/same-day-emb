import { describe, expect, it } from "vitest";

import type { QuoteRow } from "@/server/db";
import { ownChrome } from "@/components/layout/hide-on-home";

import {
  applyQueue,
  dueState,
  isFiltered,
  listPrice,
  listPriceValue,
  matchesSearch,
  missingDetails,
  nextStep,
  quoteChecklist,
  quoteKeys,
  readQueueQuery,
} from "./quote-queue";

const TODAY = "2026-12-21";

/** A synthetic quote row: every field the queue reads, nothing from a real customer. */
function quote(overrides: Partial<QuoteRow> = {}): QuoteRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    created_at: "2026-12-10T10:00:00Z",
    updated_at: "2026-12-20T10:00:00Z",
    status: "awaiting-approval",
    customer_name: "Test Customer",
    customer_email: "test@example.com",
    customer_phone: null,
    product: "Polos",
    product_category: "polos",
    garment_color: "navy",
    garment_source: "we-supply",
    quantity: 24,
    size_breakdown: null,
    decoration_method: "embroidery",
    placement: "left chest",
    artwork: "attached",
    requested_date: "2027-01-05",
    destination_zip: null,
    special_requirements: null,
    conversation: null,
    transcript: null,
    suggested_style: null,
    per_piece_low: null,
    per_piece_high: null,
    total_low: null,
    total_high: null,
    setup_fee: null,
    rush_percent: null,
    final_per_piece: null,
    final_setup_fee: null,
    final_total: null,
    other_charges: null,
    line_items: null,
    final_items: null,
    payment_link_sent_at: null,
    ...overrides,
  } as QuoteRow;
}

describe("dueState", () => {
  it("names overdue, today, tomorrow, soon and later", () => {
    expect(dueState("2026-12-19", TODAY)).toEqual({ kind: "overdue", days: -2, label: "Overdue by 2 days" });
    expect(dueState("2026-12-20", TODAY).label).toBe("Overdue by 1 day");
    expect(dueState("2026-12-21", TODAY)).toMatchObject({ kind: "today", label: "Due today" });
    expect(dueState("2026-12-22", TODAY)).toMatchObject({ kind: "soon", label: "Due tomorrow" });
    expect(dueState("2026-12-24", TODAY)).toMatchObject({ kind: "soon", label: "Due in 3 days" });
    expect(dueState("2027-01-05", TODAY)).toMatchObject({ kind: "later", days: 15 });
  });

  it("does not guess at a missing or free-text date", () => {
    expect(dueState(null, TODAY).kind).toBe("none");
    expect(dueState("next Friday", TODAY)).toEqual({ kind: "unreadable", days: null, label: "next Friday" });
  });
});

describe("next step", () => {
  it("asks for contact details before anything else", () => {
    expect(nextStep(quote({ customer_email: null }), true)?.text).toBe("Add a phone or email, then approve");
  });

  it("names the missing details", () => {
    expect(missingDetails(quote({ quantity: null, requested_date: null }))).toEqual(["quantity", "needed-by date"]);
    expect(nextStep(quote({ quantity: null, requested_date: null }), true)?.text).toBe("Confirm quantity and needed-by date with the customer");
  });

  it("does not ask for quantity or method on a multi-item quote", () => {
    expect(missingDetails(quote({ product: null, quantity: null, decoration_method: null, line_items: [{ description: "Hats", color: null, quantity: 5, perPiece: null }] }))).toEqual([]);
  });

  it("suggests the payment link only where online payment is set up", () => {
    expect(nextStep(quote({ status: "approved" }), true)?.text).toBe("Send the payment link");
    expect(nextStep(quote({ status: "approved" }), false)?.text).toBe("Waiting for payment");
    expect(nextStep(quote({ status: "approved", payment_link_sent_at: "2026-12-20T00:00:00Z" }), true)?.tone).toBe("waiting");
  });

  it("has nothing pending for paid and rejected requests", () => {
    expect(nextStep(quote({ status: "paid" }), true)).toBeNull();
    expect(nextStep(quote({ status: "rejected" }), true)).toBeNull();
  });

  it("builds the quote page checklist in order", () => {
    expect(quoteChecklist(quote({ customer_email: null, requested_date: null }), { paymentLinks: true, hasPrice: false })).toEqual([
      { text: "Add the customer's phone or email so they can get the quote", anchor: "customer" },
      { text: "Confirm needed-by date with the customer", anchor: "follow-up" },
      { text: "Set a price each, then approve and send", anchor: "price" },
    ]);
    expect(quoteChecklist(quote({ status: "paid" }), { paymentLinks: true, hasPrice: true })).toEqual([]);
  });
});

describe("search, filter and sort", () => {
  const rows = [
    quote({ id: "a0000000-0000-4000-8000-000000000000", customer_name: "Ana Diaz", customer_phone: "(909) 555-0142", requested_date: "2026-12-19", updated_at: "2026-12-18T00:00:00Z", total_low: 100, total_high: 120 }),
    quote({ id: "b0000000-0000-4000-8000-000000000000", customer_name: "Ben Ito", product: "Hats", requested_date: null, updated_at: "2026-12-20T00:00:00Z", final_total: 900 }),
    quote({ id: "c0000000-0000-4000-8000-000000000000", customer_name: "Cy Moss", requested_date: "2026-12-23", updated_at: "2026-12-19T00:00:00Z", created_at: "2026-12-19T00:00:00Z" }),
  ];
  const run = (params: Record<string, string>) => applyQueue(rows, quoteKeys, readQueueQuery(params), TODAY).map((row) => row.customer_name);

  it("keeps the old order by default: most recently updated first", () => {
    expect(run({})).toEqual(["Ben Ito", "Cy Moss", "Ana Diaz"]);
  });

  it("searches names, products and phone digits in any format", () => {
    expect(run({ q: "hats" })).toEqual(["Ben Ito"]);
    expect(run({ q: "909-555-0142" })).toEqual(["Ana Diaz"]);
    expect(run({ q: "navy cy" })).toEqual(["Cy Moss"]);
    expect(matchesSearch(quoteKeys(rows[0]!), "nobody")).toBe(false);
  });

  it("filters by due date", () => {
    expect(run({ due: "overdue" })).toEqual(["Ana Diaz"]);
    expect(run({ due: "week" })).toEqual(["Cy Moss"]);
    expect(run({ due: "none" })).toEqual(["Ben Ito"]);
  });

  it("sorts by due date with no date last, by value, and by newest", () => {
    expect(run({ sort: "due" })).toEqual(["Ana Diaz", "Cy Moss", "Ben Ito"]);
    expect(run({ sort: "value" })).toEqual(["Ben Ito", "Ana Diaz", "Cy Moss"]);
    expect(run({ sort: "newest" })[0]).toBe("Cy Moss");
  });

  it("ignores unknown options and trims the search", () => {
    expect(readQueueQuery({ q: "  x  ", sort: "drop table", due: "?" })).toEqual({ q: "x", sort: "updated", due: "any" });
    expect(isFiltered(readQueueQuery({}))).toBe(false);
  });
});

describe("list price", () => {
  it("shows the approved price first, then Jr's draft while awaiting approval, then the starting estimate", () => {
    expect(listPrice(quote({ final_total: 380, total_low: 300, total_high: 350 }), 500)).toEqual({ kind: "approved", total: 380 });
    expect(listPrice(quote({ total_low: 674, total_high: 770 }), 508)).toEqual({ kind: "draft", total: 508 });
    expect(listPrice(quote({ status: "approved", final_total: null, total_low: 674, total_high: 770 }), 508)).toEqual({ kind: "estimate", low: 674, high: 770 });
    // A draft is only shown while the quote waits for the owner.
    expect(listPrice(quote({ status: "in-progress" }), 200)).toEqual({ kind: "none" });
    expect(listPrice(quote({ total_low: null, total_high: null }), null)).toEqual({ kind: "none" });
  });

  it("sorts by the same number it shows", () => {
    expect(listPriceValue({ kind: "draft", total: 508 })).toBe(508);
    expect(listPriceValue({ kind: "estimate", low: 674, high: 770 })).toBe(770);
    expect(listPriceValue({ kind: "estimate", low: 674, high: null })).toBe(674);
    expect(listPriceValue({ kind: "none" })).toBeNull();

    const rows = [
      quote({ id: "d0000000-0000-4000-8000-000000000000", customer_name: "Draft Only", total_low: null, total_high: null }),
      quote({ id: "e0000000-0000-4000-8000-000000000000", customer_name: "Estimate", total_low: 674, total_high: 770 }),
      quote({ id: "f0000000-0000-4000-8000-000000000000", customer_name: "Nothing", total_low: null, total_high: null }),
    ];
    const drafts: Record<string, number> = { "Draft Only": 1200 };
    const keys = (row: QuoteRow) => quoteKeys(row, drafts[row.customer_name ?? ""] ?? null);
    expect(applyQueue(rows, keys, readQueueQuery({ sort: "value" }), TODAY).map((row) => row.customer_name)).toEqual(["Draft Only", "Estimate", "Nothing"]);
    // Without the draft, the same quote has no value and sorts last, as it would show "No estimate".
    expect(applyQueue(rows, (row) => quoteKeys(row), readQueueQuery({ sort: "value" }), TODAY).map((row) => row.customer_name)).toEqual(["Estimate", "Draft Only", "Nothing"]);
  });
});

describe("site header", () => {
  it("steps aside on the landing page and signed-in back office pages only", () => {
    expect(ownChrome("/")).toBe(true);
    expect(ownChrome("/admin")).toBe(true);
    expect(ownChrome("/admin/quotes/123")).toBe(true);
    expect(ownChrome("/admin/sign-in")).toBe(false);
    expect(ownChrome("/admin/welcome/abc")).toBe(false);
    expect(ownChrome("/administrator")).toBe(false);
    expect(ownChrome("/q/abc")).toBe(false);
  });
});
