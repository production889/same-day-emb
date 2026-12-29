import { describe, expect, it } from "vitest";

import { balanceCents, listStatus, monthKey, monthSummaries, orderDueLabel, orderedLabel, paymentDueLabel, shiftMonth, shortMoney, type ListedInvoice } from "./months";

const invoice = (fields: Partial<ListedInvoice>): ListedInvoice => ({
  status: "open",
  created_at: "2026-12-01T18:00:00Z",
  finalized_at: "2026-12-01T18:00:00Z",
  due_days: 7,
  totalCents: 10000,
  amount_paid_cents: null,
  ...fields,
});

describe("invoice list months", () => {
  it("dates by Los Angeles time and steps across years", () => {
    // 3 a.m. UTC on Jan 1 is still Dec 31 in Los Angeles.
    expect(monthKey("2027-01-01T03:00:00Z")).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("calls an unpaid invoice overdue once its due days have passed", () => {
    const now = new Date("2026-12-28T00:00:00Z");
    expect(listStatus(invoice({}), now)).toBe("overdue");
    expect(listStatus(invoice({ finalized_at: "2026-12-25T00:00:00Z" }), now)).toBe("unpaid");
    expect(listStatus(invoice({ status: "paid" }), now)).toBe("paid");
    expect(listStatus(invoice({ status: "draft", finalized_at: null }), now)).toBe("draft");
  });

  it("owes only what is left on finalized invoices", () => {
    expect(balanceCents(invoice({ amount_paid_cents: 2500 }))).toBe(7500);
    expect(balanceCents(invoice({ status: "draft" }))).toBe(0);
    expect(balanceCents(invoice({ totalCents: null }))).toBe(0);
  });

  it("sums each month, leaves out void, and compares with the month before", () => {
    const now = new Date("2026-12-28T00:00:00Z");
    const summaries = monthSummaries(
      [
        invoice({ status: "paid", finalized_at: "2026-11-10T18:00:00Z", amount_paid_cents: 20000, totalCents: 20000 }),
        invoice({ totalCents: 30000 }),
        invoice({ status: "void", totalCents: 99999 }),
        invoice({ status: "draft", finalized_at: null, totalCents: null }),
      ],
      now,
    );
    expect(summaries.map((entry) => entry.key)).toEqual(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    const [november, december] = summaries.slice(-2);
    expect(november).toMatchObject({ totalCents: 20000, paidCents: 20000, balanceCents: 0, changePercent: null });
    expect(december).toMatchObject({ totalCents: 30000, paidCents: 0, balanceCents: 30000, changePercent: 50 });
  });

  it("shortens money for the month cards", () => {
    expect(shortMoney(1320179)).toBe("$13.2K");
    expect(shortMoney(1100000)).toBe("$11K");
    expect(shortMoney(64800)).toBe("$648");
  });
});

describe("invoice list details", () => {
  // 10 p.m. on Dec 29 in Los Angeles is already Dec 30 in UTC.
  const now = new Date("2026-12-30T06:00:00Z");

  it("says when an order is due, in the shop's days", () => {
    expect(orderDueLabel("2026-12-30", now, false)).toEqual({ text: "Due tomorrow, Dec 30", soon: true });
    expect(orderDueLabel("2026-12-29", now, false)).toEqual({ text: "Due today, Dec 29", soon: true });
    expect(orderDueLabel("2026-12-28", now, false)).toEqual({ text: "Due yesterday, Dec 28", soon: true });
    expect(orderDueLabel("2026-12-20", now, false)).toEqual({ text: "Was due Dec 20", soon: true });
    expect(orderDueLabel("2027-01-08", now, false)).toEqual({ text: "Due Jan 8, 2027", soon: false });
  });

  it("does not flag a finished order, and shows written deadlines as they are", () => {
    expect(orderDueLabel("2026-12-30", now, true)?.soon).toBe(false);
    expect(orderDueLabel("June 12", now, false)).toEqual({ text: "Due June 12", soon: false });
    expect(orderDueLabel(null, now, false)).toBeNull();
    expect(orderDueLabel("  ", now, false)).toBeNull();
  });

  it("gives the order date and the payment due date", () => {
    expect(orderedLabel("2026-12-28T03:00:00Z", now)).toBe("Ordered Dec 27");
    expect(paymentDueLabel({ status: "open", finalized_at: "2026-12-28T20:00:00Z", due_days: 7 }, now)).toBe("Payment due Jan 4, 2027");
    expect(paymentDueLabel({ status: "open", finalized_at: "2026-12-28T20:00:00Z", due_days: null }, now)).toBe("Payment due on receipt");
    expect(paymentDueLabel({ status: "paid", finalized_at: "2026-12-28T20:00:00Z", due_days: 7 }, now)).toBeNull();
  });
});

describe("Filters: status and grouping", () => {
  const now = new Date("2026-12-29T20:00:00Z");
  const at = (iso: string, status: "draft" | "open" | "paid" | "void" = "open", totalCents: number | null = 1000) => ({ created_at: iso, finalized_at: null, status, totalCents });

  it("keeps the statuses each filter names, with overdue counted as unpaid", async () => {
    const { matchesStatus } = await import("./months");
    expect(matchesStatus("overdue", "unpaid")).toBe(true);
    expect(matchesStatus("unpaid", "overdue")).toBe(false);
    expect(matchesStatus("draft", "unpaid")).toBe(false);
    expect(matchesStatus("void", "all")).toBe(true);
    expect(matchesStatus("paid", "paid")).toBe(true);
  });

  it("groups by the shop's day, by week from Sunday, and by month, newest first", async () => {
    const { groupInvoices, groupLabel } = await import("./months");
    // 2026-12-29 03:00 UTC is still Dec 28 in Los Angeles.
    const list = [at("2026-12-29T03:00:00Z"), at("2026-12-29T20:00:00Z", "void"), at("2026-12-20T20:00:00Z", "paid", 500), at("2026-11-30T20:00:00Z")];
    expect(groupInvoices(list, "daily").map((group) => group.key)).toEqual(["2026-12-29", "2026-12-28", "2026-12-20", "2026-11-30"]);
    const weekly = groupInvoices(list, "weekly");
    expect(weekly.map((group) => [group.key, group.invoices.length, group.totalCents])).toEqual([
      ["2026-12-27", 2, 1000],
      ["2026-12-20", 1, 500],
      ["2026-11-29", 1, 1000],
    ]);
    expect(groupInvoices(list, "monthly").map((group) => group.key)).toEqual(["2026-12", "2026-11"]);
    expect(groupLabel("2026-12-29", "daily", now)).toBe("Tue, Dec 29");
    expect(groupLabel("2026-12-27", "weekly", now)).toBe("Dec 27 – Jan 2, 2027");
    expect(groupLabel("2026-12", "monthly", now)).toBe("December 2026");
  });
});
