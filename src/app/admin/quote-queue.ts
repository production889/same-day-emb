import type { QuoteRow, QuoteStatus } from "@/server/db";

/**
 * The Quotes work queue: search, filters, sorting, due dates and the next step for each request.
 * Pure code over rows already loaded, so it is easy to test and changes no data.
 */

export const SORTS = ["updated", "due", "newest", "value"] as const;
export type QueueSort = (typeof SORTS)[number];
export const SORT_LABELS: Record<QueueSort, string> = {
  updated: "Recently updated",
  due: "Due date, soonest first",
  newest: "Newest request",
  value: "Highest value",
};

export const DUE_FILTERS = ["any", "overdue", "week", "none"] as const;
export type DueFilter = (typeof DUE_FILTERS)[number];
export const DUE_FILTER_LABELS: Record<DueFilter, string> = {
  any: "Any due date",
  overdue: "Overdue",
  week: "Due in the next 7 days",
  none: "No due date given",
};

export interface QueueQuery {
  q: string;
  sort: QueueSort;
  due: DueFilter;
}

export function readQueueQuery(params: { q?: string; sort?: string; due?: string }): QueueQuery {
  return {
    q: (params.q ?? "").trim().slice(0, 80),
    sort: SORTS.find((sort) => sort === params.sort) ?? "updated",
    due: DUE_FILTERS.find((due) => due === params.due) ?? "any",
  };
}

/** True when anything other than the default view is asked for. */
export function isFiltered(query: QueueQuery): boolean {
  return query.q !== "" || query.due !== "any" || query.sort !== "updated";
}

// ---------------------------------------------------------------------------
// Due dates
// ---------------------------------------------------------------------------

export type DueKind = "none" | "unreadable" | "overdue" | "today" | "soon" | "later";

export interface DueState {
  kind: DueKind;
  /** Days from today; negative when past. Null without a readable date. */
  days: number | null;
  /** Short words for the queue, such as "Overdue by 2 days" or "Due in 3 days". */
  label: string;
}

/** Within this many days a date counts as soon. */
export const SOON_DAYS = 3;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function dayNumber(iso: string): number {
  return Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
}

export function dueState(requestedDate: string | null, todayIso: string): DueState {
  if (requestedDate === null || requestedDate.trim() === "") return { kind: "none", days: null, label: "No date given" };
  if (!ISO_DATE.test(requestedDate) || Number.isNaN(Date.parse(`${requestedDate}T00:00:00Z`))) return { kind: "unreadable", days: null, label: requestedDate };
  const days = dayNumber(requestedDate) - dayNumber(todayIso);
  if (days < 0) return { kind: "overdue", days, label: `Overdue by ${-days} day${days === -1 ? "" : "s"}` };
  if (days === 0) return { kind: "today", days, label: "Due today" };
  if (days === 1) return { kind: "soon", days, label: "Due tomorrow" };
  if (days <= SOON_DAYS) return { kind: "soon", days, label: `Due in ${days} days` };
  return { kind: "later", days, label: `Due in ${days} days` };
}

/** Statuses where a date still needs watching. A paid order is still being made, so it counts. */
export function dueMatters(status: QuoteStatus): boolean {
  return status !== "rejected";
}

// ---------------------------------------------------------------------------
// Next step
// ---------------------------------------------------------------------------

export interface NextStep {
  text: string;
  /** "action": staff can do it now. "waiting": it waits on the customer. */
  tone: "action" | "waiting";
}

type StepQuote = Pick<
  QuoteRow,
  "status" | "customer_email" | "customer_phone" | "quantity" | "product" | "decoration_method" | "requested_date" | "line_items" | "payment_link_sent_at"
>;

/** What the chat has not collected yet, in plain words. Only what the row itself shows as missing. */
export function missingDetails(quote: StepQuote): string[] {
  const missing: string[] = [];
  if (quote.line_items === null && (quote.product === null || quote.product === "")) missing.push("what to decorate");
  if (quote.line_items === null && quote.quantity === null) missing.push("quantity");
  if (quote.decoration_method === null && quote.line_items === null) missing.push("embroidery or print");
  if (quote.requested_date === null || quote.requested_date === "") missing.push("needed-by date");
  if (quote.customer_email === null && quote.customer_phone === null) missing.push("a phone or email");
  return missing;
}

/**
 * The one thing to do next, worked out from the row. Null when nothing is pending (paid, rejected).
 * `paymentLinks` is whether online payment is set up, so "send the payment link" is only suggested when it can be.
 */
export function nextStep(quote: StepQuote, paymentLinks: boolean): NextStep | null {
  switch (quote.status) {
    case "awaiting-approval": {
      if (quote.customer_email === null && quote.customer_phone === null) return { text: "Add a phone or email, then approve", tone: "action" };
      const missing = missingDetails(quote);
      if (missing.length > 0) return { text: `Confirm ${listWords(missing)} with the customer`, tone: "action" };
      return { text: "Check the price and approve", tone: "action" };
    }
    case "in-progress": {
      const missing = missingDetails(quote);
      return { text: missing.length > 0 ? `Chat still open. Missing ${listWords(missing)}` : "Chat still open", tone: "waiting" };
    }
    case "approved":
      if (paymentLinks && quote.payment_link_sent_at === null) return { text: "Send the payment link", tone: "action" };
      return { text: "Waiting for payment", tone: "waiting" };
    default:
      return null;
  }
}

function listWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Search, filter, sort
// ---------------------------------------------------------------------------

/** What the queue needs from any row, quote or paid invoice. */
export interface QueueKeys {
  /** Text the search looks through. */
  searchText: Array<string | number | null>;
  updatedAt: string;
  createdAt: string;
  /** YYYY-MM-DD or free text, or null. */
  due: string | null;
  /** Dollars, or null when there is no price yet. */
  value: number | null;
}

export function matchesSearch(keys: QueueKeys, q: string): boolean {
  if (q === "") return true;
  const haystack = keys.searchText.filter((part) => part !== null).join(" ").toLowerCase();
  const digits = q.replace(/\D/g, "");
  // Phone numbers are stored in different shapes, so a search of 4+ digits also matches by digits alone.
  if (digits.length >= 4 && haystack.replace(/\D/g, "").includes(digits)) return true;
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

export function matchesDue(keys: QueueKeys, due: DueFilter, todayIso: string): boolean {
  if (due === "any") return true;
  const state = dueState(keys.due, todayIso);
  if (due === "none") return state.kind === "none";
  if (due === "overdue") return state.kind === "overdue";
  return state.days !== null && state.days >= 0 && state.days <= 7;
}

function time(iso: string): number {
  const value = new Date(iso).getTime();
  return Number.isNaN(value) ? 0 : value;
}

/** Filters and sorts a copy. Rows with no date or no price go last in those sorts. */
export function applyQueue<T>(entries: readonly T[], keysOf: (entry: T) => QueueKeys, query: QueueQuery, todayIso: string): T[] {
  const kept = entries.filter((entry) => {
    const keys = keysOf(entry);
    return matchesSearch(keys, query.q) && matchesDue(keys, query.due, todayIso);
  });
  const compare = (a: T, b: T): number => {
    const x = keysOf(a);
    const y = keysOf(b);
    switch (query.sort) {
      case "due": {
        const dx = dueState(x.due, todayIso).days;
        const dy = dueState(y.due, todayIso).days;
        if (dx === null || dy === null) return dx === dy ? time(y.updatedAt) - time(x.updatedAt) : dx === null ? 1 : -1;
        return dx - dy || time(y.updatedAt) - time(x.updatedAt);
      }
      case "newest":
        return time(y.createdAt) - time(x.createdAt);
      case "value":
        if (x.value === null || y.value === null) return x.value === y.value ? 0 : x.value === null ? 1 : -1;
        return y.value - x.value;
      default:
        return time(y.updatedAt) - time(x.updatedAt);
    }
  };
  return [...kept].sort(compare);
}

/** The price a queue row shows, and sorts by. */
export type ListPrice =
  | { kind: "approved"; total: number }
  | { kind: "draft"; total: number }
  | { kind: "estimate"; low: number; high: number | null }
  | { kind: "none" };

/**
 * The approved price when there is one. Before approval, the assistant's draft total (it only fills in the
 * approval form; nothing reaches the customer), else the starting estimate the customer saw.
 */
export function listPrice(quote: Pick<QuoteRow, "status" | "final_total" | "total_low" | "total_high">, draftTotal: number | null): ListPrice {
  if (quote.final_total !== null) return { kind: "approved", total: quote.final_total };
  if (quote.status === "awaiting-approval" && draftTotal !== null) return { kind: "draft", total: draftTotal };
  if (quote.total_low !== null) return { kind: "estimate", low: quote.total_low, high: quote.total_high };
  return { kind: "none" };
}

/** The number "Highest value" sorts by: the shown total, or the top of the shown estimate. */
export function listPriceValue(price: ListPrice): number | null {
  switch (price.kind) {
    case "approved":
    case "draft":
      return price.total;
    case "estimate":
      return price.high ?? price.low;
    default:
      return null;
  }
}

/** The queue keys of a quote row. `draftTotal` is the assistant's draft total, if it priced the quote. */
export function quoteKeys(quote: QuoteRow, draftTotal: number | null = null): QueueKeys {
  return {
    searchText: [
      quote.customer_name,
      quote.customer_email,
      quote.customer_phone,
      quote.product,
      quote.garment_color,
      quote.placement,
      quote.special_requirements,
      quote.company_name,
      ...(quote.line_items ?? []).map((line) => `${line.color ?? ""} ${line.description}`),
      quote.id.slice(0, 8),
    ],
    updatedAt: quote.updated_at,
    createdAt: quote.created_at,
    due: quote.requested_date,
    value: listPriceValue(listPrice(quote, draftTotal)),
  };
}

// ---------------------------------------------------------------------------
// Quote page checklist
// ---------------------------------------------------------------------------

export interface ChecklistItem {
  text: string;
  /** The section of the quote page where it is done. */
  anchor: "customer" | "job" | "price" | "follow-up";
}

/**
 * What still has to happen on one quote, in order, from the row alone. Empty when nothing is pending.
 * `hasPrice` is whether the approval form starts with a price filled in (the estimate or the assistant's).
 */
export function quoteChecklist(quote: StepQuote, options: { paymentLinks: boolean; hasPrice: boolean }): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const missing = missingDetails(quote).filter((detail) => detail !== "a phone or email");
  const noContact = quote.customer_email === null && quote.customer_phone === null;
  if (quote.status === "awaiting-approval") {
    if (noContact) items.push({ text: "Add the customer's phone or email so they can get the quote", anchor: "customer" });
    for (const detail of missing) items.push({ text: `Confirm ${detail} with the customer`, anchor: "follow-up" });
    items.push({ text: options.hasPrice ? "Check the price, then approve and send" : "Set a price each, then approve and send", anchor: "price" });
  } else if (quote.status === "in-progress") {
    if (noContact) items.push({ text: "No phone or email yet: the chat has not collected one", anchor: "customer" });
    for (const detail of missing) items.push({ text: `The chat has not collected ${detail} yet`, anchor: "job" });
  } else if (quote.status === "approved") {
    if (options.paymentLinks && quote.payment_link_sent_at === null) items.push({ text: "Send the payment link, so the customer can pay", anchor: "price" });
  }
  return items;
}
