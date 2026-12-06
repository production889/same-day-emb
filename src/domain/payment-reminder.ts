import { formatCents, type InvoiceItem } from "./invoice";

/** Longest reminder a person can send from the page. About four text-message segments. */
export const MAX_REMINDER_LENGTH = 600;

export interface ReminderFacts {
  /** The customer's first name, already checked as safe to greet with, or null. */
  firstName: string | null;
  /** The invoice number the customer sees (Stripe's), or ours if Stripe's is not known. */
  number: string;
  items: InvoiceItem[];
  /** The total of the finalized invoice. Null leaves the amount out of the text. */
  totalCents: number | null;
  /** "Dec 10", or the customer's own words for when they need it. Null leaves it out. */
  neededBy: string | null;
  /** Stripe's page where the customer pays. */
  payUrl: string;
}

/** "24 black hats", "24 black hats and 12 tees", "24 black hats, 12 tees and 2 more items". */
export function orderSummary(items: InvoiceItem[]): string {
  const goods = items.filter((item) => item.kind === "item").map((item) => `${item.quantity} ${item.description.trim()}`);
  if (goods.length === 0) return "your order";
  if (goods.length === 1) return goods[0] ?? "your order";
  if (goods.length === 2) return `${goods[0]} and ${goods[1]}`;
  const rest = goods.length - 2;
  return `${goods[0]}, ${goods[1]} and ${rest} more item${rest === 1 ? "" : "s"}`;
}

/**
 * The wording for a text asking a customer to pay an open invoice. It is built only from the invoice
 * itself (no AI), and staff can edit it before sending.
 */
export function paymentReminderText(facts: ReminderFacts): string {
  const greeting = facts.firstName ? `Hi ${facts.firstName}, this is Same Day Embroidery.` : "Hi, this is Same Day Embroidery.";
  const amount = facts.totalCents === null ? "" : ` (${formatCents(facts.totalCents)})`;
  const when = facts.neededBy ? ` It's needed by ${facts.neededBy}, so please pay when you can.` : " Please pay when you can.";
  return `${greeting} Friendly reminder that invoice ${facts.number}${amount} for ${orderSummary(facts.items)} is still open.${when} Pay here: ${facts.payUrl} Thank you!`;
}
