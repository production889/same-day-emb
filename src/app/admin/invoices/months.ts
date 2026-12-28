import type { InvoiceStatus } from "@/domain/invoice";

/** The shop's time zone: an invoice belongs to the month it was dated in Los Angeles. */
const ZONE = "America/Los_Angeles";

/** What the invoice list shows on each row's status pill. */
export type ListStatus = "draft" | "unpaid" | "overdue" | "paid" | "void";

export const LIST_STATUS_LABELS: Record<ListStatus, string> = {
  draft: "Draft",
  unpaid: "Unpaid",
  overdue: "Overdue",
  paid: "Paid",
  void: "Void",
};

export const LIST_STATUS_CLASSES: Record<ListStatus, string> = {
  draft: "bg-raised text-slate",
  unpaid: "bg-notice/15 text-notice",
  overdue: "bg-danger/10 text-danger",
  paid: "bg-emerald-50 text-emerald-700",
  void: "bg-raised text-slate line-through",
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** "2026-12" for a timestamp, in the shop's time zone. */
export function monthKey(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", timeZone: ZONE }).formatToParts(new Date(iso));
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

function parseKey(key: string): [number, number] {
  const [year = 0, month = 1] = key.split("-").map(Number);
  return [year, month];
}

/** The month before or after a "2026-12" key. */
export function shiftMonth(key: string, by: number): string {
  const [year, month] = parseKey(key);
  const date = new Date(Date.UTC(year, month - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function isMonthKey(text: string | undefined): text is string {
  return text !== undefined && /^\d{4}-(0[1-9]|1[0-2])$/.test(text);
}

/** "Dec 2026" for "2026-12". */
export function monthLabel(key: string, style: "short" | "long" = "short"): string {
  const [year, month] = parseKey(key);
  return new Intl.DateTimeFormat("en-US", { month: style, year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
}

/** The fields of an invoice the list works from. */
export interface ListedInvoice {
  status: InvoiceStatus;
  created_at: string;
  finalized_at: string | null;
  due_days: number | null;
  /** The invoice total, or null while no price is set. */
  totalCents: number | null;
  amount_paid_cents: number | null;
}

/** An invoice is dated the day it was finalized; a draft, the day it was made. */
export function invoiceMonth(invoice: Pick<ListedInvoice, "created_at" | "finalized_at">): string {
  return monthKey(invoice.finalized_at ?? invoice.created_at);
}

export function listStatus(invoice: Pick<ListedInvoice, "status" | "finalized_at" | "due_days">, now: Date): ListStatus {
  if (invoice.status === "draft") return "draft";
  if (invoice.status === "paid") return "paid";
  if (invoice.status === "void") return "void";
  if (invoice.finalized_at !== null && invoice.due_days !== null) {
    const due = new Date(invoice.finalized_at).getTime() + invoice.due_days * DAY_MS;
    if (due < now.getTime()) return "overdue";
  }
  return "unpaid";
}

/** What is still owed on a finalized, unpaid invoice. */
export function balanceCents(invoice: Pick<ListedInvoice, "status" | "totalCents" | "amount_paid_cents">): number {
  if (invoice.status !== "open" || invoice.totalCents === null) return 0;
  return Math.max(0, invoice.totalCents - (invoice.amount_paid_cents ?? 0));
}

export interface MonthSummary {
  key: string;
  /** Everything invoiced that month, drafts included, void left out. */
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  /** Percent change from the month before, or null when that month had nothing. */
  changePercent: number | null;
}

/** One summary per month, oldest first, from the earliest invoice (at most two years back) to this month. */
export function monthSummaries(invoices: ListedInvoice[], now: Date): MonthSummary[] {
  const current = monthKey(now.toISOString());
  const oldestAllowed = shiftMonth(current, -23);
  const months = invoices.map(invoiceMonth).filter((key) => key >= oldestAllowed && key <= current);
  let first = months.reduce((oldest, key) => (key < oldest ? key : oldest), current);
  // Show at least a few months so the strip never looks empty.
  if (first > shiftMonth(current, -4)) first = shiftMonth(current, -4);

  const byMonth = new Map<string, { totalCents: number; paidCents: number; balanceCents: number }>();
  for (let key = first; key <= current; key = shiftMonth(key, 1)) {
    byMonth.set(key, { totalCents: 0, paidCents: 0, balanceCents: 0 });
  }
  for (const invoice of invoices) {
    const sums = byMonth.get(invoiceMonth(invoice));
    if (!sums || invoice.status === "void" || invoice.totalCents === null) continue;
    sums.totalCents += invoice.totalCents;
    if (invoice.status === "paid") sums.paidCents += invoice.amount_paid_cents ?? invoice.totalCents;
    sums.balanceCents += balanceCents(invoice);
  }

  const summaries: MonthSummary[] = [];
  let previous: number | null = null;
  for (const [key, sums] of byMonth) {
    const changePercent = previous === null || previous === 0 ? null : Math.round(((sums.totalCents - previous) / previous) * 100);
    summaries.push({ key, ...sums, changePercent });
    previous = sums.totalCents;
  }
  return summaries;
}

/** "$13.2K" for the month cards. */
export function shortMoney(cents: number): string {
  const dollars = cents / 100;
  if (Math.abs(dollars) >= 1000) return `$${(dollars / 1000).toFixed(dollars >= 100000 ? 0 : 1).replace(/\.0$/, "")}K`;
  return `$${Math.round(dollars)}`;
}
