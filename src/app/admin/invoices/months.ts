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
  draft: "text-slate",
  unpaid: "text-notice",
  overdue: "text-danger",
  paid: "text-emerald-700",
  void: "text-slate line-through",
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
    // A deposit on an open invoice counts as paid too.
    if (invoice.status === "paid") sums.paidCents += invoice.amount_paid_cents ?? invoice.totalCents;
    else if (invoice.status === "open") sums.paidCents += invoice.amount_paid_cents ?? 0;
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

const SHOP_ZONE = "America/Los_Angeles";

/** The shop's calendar day for a moment, as "2026-12-29". */
function shopDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: SHOP_ZONE }).format(at);
}

/** "Dec 29", or "Dec 29, 2027" when it is not this year. */
function shortDay(day: string, now: Date): string {
  const date = new Date(`${day}T12:00:00Z`);
  const sameYear = day.slice(0, 4) === shopDay(now).slice(0, 4);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(date);
}

/** Whole days from the shop's today to `day` (negative when it has passed). */
function daysFromToday(day: string, now: Date): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${shopDay(now)}T00:00:00Z`)) / DAY_MS);
}

/** "today", "tomorrow", "yesterday", or "in 3 days" / "5 days ago". */
function relativeDay(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/** The day the order was taken: when the invoice was started, in the shop's time zone. */
export function orderedLabel(createdAt: string, now: Date): string {
  const at = new Date(createdAt);
  return Number.isNaN(at.getTime()) ? "" : `Ordered ${shortDay(shopDay(at), now)}`;
}

/**
 * When the order is due (the invoice's "needed by" date). A picked date reads "Due tomorrow, Dec 30";
 * text from an email is shown as written. `soon` marks today, tomorrow and past due dates of an order
 * not yet done, for highlighting.
 */
export function orderDueLabel(deadline: string | null, now: Date, done: boolean): { text: string; soon: boolean } | null {
  if (!deadline?.trim()) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(`${deadline}T00:00:00Z`))) return { text: `Due ${deadline.trim()}`, soon: false };
  const days = daysFromToday(deadline, now);
  const when = shortDay(deadline, now);
  const text = Math.abs(days) <= 1 ? `Due ${relativeDay(days)}, ${when}` : days < 0 ? `Was due ${when}` : `Due ${when}`;
  return { text, soon: !done && days <= 1 };
}

/** When payment is due on a finalized, unpaid invoice: "Payment due Jan 4", or null. */
export function paymentDueLabel(invoice: Pick<ListedInvoice, "status" | "finalized_at" | "due_days">, now: Date): string | null {
  if (invoice.status !== "open" || invoice.finalized_at === null) return null;
  if (invoice.due_days === null) return "Payment due on receipt";
  const due = new Date(new Date(invoice.finalized_at).getTime() + invoice.due_days * DAY_MS);
  return `Payment due ${shortDay(shopDay(due), now)}`;
}

/** Which invoices a Status filter keeps. Unpaid includes overdue ones; drafts and void ones show only under All. */
export function matchesStatus(status: ListStatus, filter: "all" | "paid" | "unpaid" | "overdue"): boolean {
  if (filter === "all") return true;
  if (filter === "unpaid") return status === "unpaid" || status === "overdue";
  return status === filter;
}

/** The shop's calendar day an invoice is dated: finalized, or made for a draft. */
export function invoiceDay(invoice: Pick<ListedInvoice, "created_at" | "finalized_at">): string {
  return shopDay(new Date(invoice.finalized_at ?? invoice.created_at));
}

/** The day, the week (keyed by its Sunday) or the month an invoice falls in. */
export function groupKey(invoice: Pick<ListedInvoice, "created_at" | "finalized_at">, group: "daily" | "weekly" | "monthly"): string {
  if (group === "monthly") return invoiceMonth(invoice);
  const day = invoiceDay(invoice);
  if (group === "daily") return day;
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return date.toISOString().slice(0, 10);
}

/** "Tue, Dec 29", "Dec 27 – Jan 2" or "December 2026", for a group's heading. */
export function groupLabel(key: string, group: "daily" | "weekly" | "monthly", now: Date): string {
  if (group === "monthly") return monthLabel(key, "long");
  if (group === "daily") {
    const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${key}T12:00:00Z`));
    return `${weekday}, ${shortDay(key, now)}`;
  }
  const end = new Date(`${key}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 6);
  return `${shortDay(key, now)} – ${shortDay(end.toISOString().slice(0, 10), now)}`;
}

/** Invoices in groups, newest group first. Within a group they keep the order they came in. */
export function groupInvoices<T extends Pick<ListedInvoice, "created_at" | "finalized_at" | "status" | "totalCents">>(
  invoices: T[],
  group: "daily" | "weekly" | "monthly",
): Array<{ key: string; invoices: T[]; totalCents: number }> {
  const groups = new Map<string, T[]>();
  for (const invoice of invoices) {
    const key = groupKey(invoice, group);
    groups.set(key, [...(groups.get(key) ?? []), invoice]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([key, members]) => ({
      key,
      invoices: members,
      // Void invoices count for nothing, as in the month totals.
      totalCents: members.reduce((sum, invoice) => sum + (invoice.status === "void" ? 0 : (invoice.totalCents ?? 0)), 0),
    }));
}
