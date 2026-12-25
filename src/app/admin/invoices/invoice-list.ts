import { problems, totals } from "@/domain/invoice";
import { businessToday } from "@/domain/pricing";
import { toDraft, type InvoiceRow } from "@/server/invoice-db";
import type { InvoiceSearch, ListedInvoice } from "@/server/list-search";

import { calendarDay } from "../format";

/**
 * The Invoices list: what its address asks for, and for each invoice where it stands and the next step.
 * Pure code over a row, so it is easy to test and changes no data. The search itself is in server/list-search.ts.
 */

export const STATUSES = ["all", "draft", "open", "paid", "void"] as const;
export const STATUS_TABS: Record<InvoiceSearch["status"], string> = { all: "All", draft: "Drafts", open: "Not paid", paid: "Paid", void: "Void" };

export const DATES = ["any", "late", "week", "overdue", "month"] as const;
export const DATE_LABELS: Record<InvoiceSearch["date"], string> = {
  any: "Any date",
  late: "Payment late",
  week: "Needed in the next 7 days",
  overdue: "Needed by, overdue",
  month: "Created this month",
};

export const SORTS = ["action", "needed", "newest", "value"] as const;
export const SORT_LABELS: Record<InvoiceSearch["sort"], string> = {
  action: "Needs action first",
  needed: "Needed by, soonest first",
  newest: "Newest invoice",
  value: "Highest total",
};

export type InvoiceQuery = Pick<InvoiceSearch, "q" | "status" | "date" | "sort">;

export function readInvoiceQuery(params: { q?: string; status?: string; date?: string; sort?: string }): InvoiceQuery {
  return {
    q: (params.q ?? "").trim().slice(0, 80),
    status: STATUSES.find((status) => status === params.status) ?? "all",
    date: DATES.find((date) => date === params.date) ?? "any",
    sort: SORTS.find((sort) => sort === params.sort) ?? "action",
  };
}

/** True when anything other than the default view of a tab is asked for. */
export const isFiltered = (query: InvoiceQuery): boolean => query.q !== "" || query.date !== "any" || query.sort !== "action";

/** How many rows to show: a page, or more after "Show more". */
export function readLimit(show: string | undefined, page: number): number {
  const asked = Number(show);
  return Number.isInteger(asked) && asked > page ? Math.min(asked, page * 10) : page;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
/** The shop's calendar day of a moment. */
const shopDay = (moment: string | Date) => businessToday(new Date(moment));
/** "Dec 22", or "Dec 22, 2025" in another year. */
export function shortDay(iso: string, today: string): string {
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}
export const shortMoment = (moment: string | Date, today: string): string => shortDay(shopDay(moment), today);

/** The day payment is due: its terms, counted from the day it was finalized. Null before that. */
export function paymentDue(invoice: Pick<InvoiceRow, "finalized_at" | "due_days">): string | null {
  if (invoice.finalized_at === null || invoice.due_days === null) return null;
  return new Date((dayNumber(shopDay(invoice.finalized_at)) + invoice.due_days) * 86_400_000).toISOString().slice(0, 10);
}

/** The needed-by date in words. The customer's own words are shown as they wrote them. */
export const neededBy = (deadline: string | null): string => (deadline === null || deadline === "" ? "Not given" : ISO_DAY.test(deadline) ? calendarDay(deadline) : deadline);

/** Whether being near or past the needed-by date still matters, so a finished order isn't called overdue. */
export const dueMatters = (invoice: Pick<InvoiceRow, "status">): boolean => invoice.status === "draft" || invoice.status === "open";

export const invoiceTotal = (invoice: InvoiceRow): number | null => invoice.total_cents ?? totals(toDraft(invoice)).totalCents;

export interface Standing {
  /** Its latest date in words, such as "Emailed Dec 20, due Dec 27". */
  when: string;
  tone: "late" | "notice" | "quiet";
  /** The one thing to do next. */
  step: string;
  /** True when it waits on staff, not on the customer. */
  needsStaff: boolean;
  button: { label: string; path: "" | "/remind" };
}

const days = (count: number) => `${count} day${count === 1 ? "" : "s"}`;

export function standing(invoice: ListedInvoice, today: string): Standing {
  const open = { label: "Open", path: "" } as const;
  if (invoice.status === "draft") {
    const left = problems(toDraft(invoice)).filter((problem) => problem.blocking).length;
    return {
      when: invoice.needs_review ? "Needs review" : `Edited ${shortMoment(invoice.updated_at, today)}`,
      tone: invoice.needs_review ? "notice" : "quiet",
      step: left === 0 ? "Ready to finalize" : `${left} thing${left === 1 ? "" : "s"} to confirm`,
      needsStaff: true,
      button: { label: left === 0 ? "Review draft" : "Finish draft", path: "" },
    };
  }
  if (invoice.status === "paid") {
    return { when: invoice.paid_at ? `Paid ${shortMoment(invoice.paid_at, today)}` : "Paid", tone: "quiet", step: "Nothing to do", needsStaff: false, button: open };
  }
  if (invoice.status === "void") {
    return { when: invoice.voided_at ? `Voided ${shortMoment(invoice.voided_at, today)}` : "Void", tone: "quiet", step: "Nothing to do", needsStaff: false, button: open };
  }
  const due = paymentDue(invoice);
  const late = due === null ? 0 : dayNumber(today) - dayNumber(due);
  if (late > 0) return { when: `Payment ${days(late)} late`, tone: "late", step: "Send a payment reminder", needsStaff: true, button: { label: "Text a reminder", path: "/remind" } };
  const dueWords = due === null ? "" : late === 0 ? ", due today" : `, due ${shortDay(due, today)}`;
  const finalized = invoice.finalized_at ? `Finalized ${shortMoment(invoice.finalized_at, today)}` : "Finalized";
  if (invoice.sent_at === null && !invoice.link_texted) {
    return { when: `${finalized}, not sent${dueWords}`, tone: "quiet", step: "Send it to the customer", needsStaff: true, button: { label: "Open to send", path: "" } };
  }
  return {
    when: `${invoice.sent_at ? `Emailed ${shortMoment(invoice.sent_at, today)}` : `${finalized}, link texted`}${dueWords}`,
    tone: "quiet",
    step: "Waiting for payment",
    needsStaff: false,
    button: open,
  };
}
