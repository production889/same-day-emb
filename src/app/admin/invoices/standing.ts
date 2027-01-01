import { problems } from "@/domain/invoice";
import { businessToday } from "@/domain/pricing";
import { toDraft, type InvoiceRow } from "@/server/invoice-db";
import type { ListedInvoice } from "@/server/list-search";

/**
 * Where an invoice stands and the next step, for the Customers list. Pure code over a row, so it is easy to
 * test and changes no data.
 */

/** How many rows to show: a page, or more after "Show more". */
export function readLimit(show: string | undefined, page: number): number {
  const asked = Number(show);
  return Number.isInteger(asked) && asked > page ? Math.min(asked, page * 10) : page;
}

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
