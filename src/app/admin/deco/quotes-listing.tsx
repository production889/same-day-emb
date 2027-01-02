import Link from "next/link";

import { formatCents } from "@/domain/invoice";
import type { QuoteRow, QuoteStatus } from "@/server/db";
import type { InvoiceRow } from "@/server/invoice-db";

import { DueBadge } from "../due-badge";
import { STATUS_LABELS, calendarDay, decorationLine, jobTitle, money } from "../format";
import { DUE_FILTERS, DUE_FILTER_LABELS, SORTS, SORT_LABELS, listPrice, nextStep, type QueueQuery } from "../quote-queue";
import { DecoSheet, DecoFooter, DecoStatus, DecoTabs, type DecoTone } from "./listing";

export type QuoteEntry = { kind: "quote"; quote: QuoteRow; at: string } | { kind: "invoice"; invoice: InvoiceRow; at: string; totalCents: number | null };

const TONES: Record<QuoteStatus, DecoTone> = {
  "awaiting-approval": "yellow",
  "in-progress": "blue",
  approved: "blue",
  paid: "green",
  rejected: "red",
};

const FORM_ID = "deco-quote-filters";

const updated = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Los_Angeles" }).format(
    new Date(iso),
  );

/**
 * The Quotes queue laid out like Business Hub's Quotes listing: status tabs with counts, a table whose second
 * header row holds the filters, and a footer. It runs on the same data, search, filters and links as the
 * standard queue (the filters are the same GET form fields), so nothing here decides anything new.
 */
export function DecoQuotesListing({
  status,
  counts,
  waiting,
  entries,
  shown,
  query,
  filtered,
  draftOf,
  today,
  paymentLinks,
  limitNote,
  emptyText,
}: {
  status: QuoteStatus;
  counts: Record<QuoteStatus, number>;
  waiting: number;
  entries: readonly QuoteEntry[];
  shown: readonly QuoteEntry[];
  query: QueueQuery;
  filtered: boolean;
  draftOf: (quote: QuoteRow) => number | null;
  today: string;
  paymentLinks: boolean;
  limitNote: string;
  emptyText: string;
}) {
  const tabs = [
    { key: "inbox", href: "/admin/inbox", label: "For you", count: waiting },
    ...(Object.keys(STATUS_LABELS) as QuoteStatus[]).map((key) => ({ key, href: `/admin?status=${key}`, label: STATUS_LABELS[key], count: counts[key] })),
  ];
  return (
    <div className="deco-page">
      <div className="min-w-0">
        <h1 className="sr-only">Quotes</h1>
        <div className="deco-toolbar">
          <DecoTabs label="Quote status" tabs={tabs} current={status} />
          <label className="mb-1.5 flex items-center gap-2 text-sm">
            Sort by
            <select name="sort" form={FORM_ID} defaultValue={query.sort} className="deco-input w-auto">
              {SORTS.map((sort) => (
                <option key={sort} value={sort}>
                  {SORT_LABELS[sort]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <form id={FORM_ID} method="get" action="/admin" role="search" aria-label="Search and sort quotes">
          <input type="hidden" name="status" value={status} />
        </form>
        <DecoSheet label="Quotes table">
          <table className="deco-table min-w-[54rem]">
            <caption className="sr-only">{STATUS_LABELS[status]} quotes</caption>
            <thead>
              <tr>
                <th scope="col">Job</th>
                <th scope="col">Customer</th>
                <th scope="col">Phone</th>
                <th scope="col">Status</th>
                <th scope="col">Value</th>
                <th scope="col">Needed by</th>
                <th scope="col">Updated</th>
                <th scope="col">Next step</th>
                <th scope="col">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
              <tr className="deco-filter-row">
                <th colSpan={3}>
                  <label>
                    <span className="sr-only">Search customer, email, phone or product</span>
                    <input
                      type="search"
                      name="q"
                      form={FORM_ID}
                      defaultValue={query.q}
                      maxLength={80}
                      autoComplete="off"
                      placeholder="Customer, email, phone or product"
                      className="deco-input"
                    />
                  </label>
                </th>
                <th />
                <th />
                <th>
                  <label>
                    <span className="sr-only">Due date</span>
                    <select name="due" form={FORM_ID} defaultValue={query.due} className="deco-input">
                      {DUE_FILTERS.map((due) => (
                        <option key={due} value={due}>
                          {DUE_FILTER_LABELS[due]}
                        </option>
                      ))}
                    </select>
                  </label>
                </th>
                <th />
                <th />
                <th>
                  <button type="submit" form={FORM_ID} className="deco-button w-full justify-center">
                    Search
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center">
                    <p className="font-medium">{filtered ? "No quotes match these filters." : emptyText}</p>
                    {filtered ? (
                      <Link href={`/admin?status=${status}`} className="deco-link mt-2 inline-block text-sm">
                        Clear search and filters
                      </Link>
                    ) : null}
                  </td>
                </tr>
              ) : (
                shown.map((entry) => (entry.kind === "quote" ? <QuoteRowView key={entry.quote.id} entry={entry} draftTotal={draftOf(entry.quote)} today={today} paymentLinks={paymentLinks} /> : <InvoiceRowView key={entry.invoice.id} entry={entry} today={today} />))
              )}
            </tbody>
          </table>
          <DecoFooter shown={shown.length} total={entries.length} noun="quotes">
            {limitNote}
            {filtered ? (
              <Link href={`/admin?status=${status}`} className="deco-link ml-2">
                Clear filters
              </Link>
            ) : null}
          </DecoFooter>
        </DecoSheet>
      </div>
    </div>
  );
}

function QuoteRowView({ entry, draftTotal, today, paymentLinks }: { entry: Extract<QuoteEntry, { kind: "quote" }>; draftTotal: number | null; today: string; paymentLinks: boolean }) {
  const { quote } = entry;
  const href = `/admin/quotes/${quote.id}`;
  const price = listPrice(quote, draftTotal);
  const step = nextStep(quote, paymentLinks);
  return (
    <tr>
      <td>
        <Link href={href} className="deco-link font-medium">
          {jobTitle(quote)}
        </Link>
        <p className="text-sm text-slate">{decorationLine(quote)}</p>
      </td>
      <td>
        <p>{quote.customer_name ?? "No name yet"}</p>
        {quote.customer_email ? <p className="text-sm break-all text-slate">{quote.customer_email}</p> : null}
      </td>
      <td className="whitespace-nowrap">{quote.customer_phone ?? "N/A"}</td>
      <td>
        <DecoStatus tone={TONES[quote.status]}>{STATUS_LABELS[quote.status]}</DecoStatus>
      </td>
      <td className="text-right whitespace-nowrap tabular-nums">
        {price.kind === "approved" || price.kind === "draft" ? (
          <>
            <p>{money(price.total)}</p>
            <p className="text-xs text-slate">{price.kind === "approved" ? "Approved" : "Jr's draft, before tax"}</p>
          </>
        ) : price.kind === "estimate" ? (
          <>
            <p>
              {money(price.low)}–{money(price.high)}
            </p>
            <p className="text-xs text-slate">Starting estimate</p>
          </>
        ) : (
          <span className="text-slate">No estimate</span>
        )}
      </td>
      <td className="whitespace-nowrap">
        {calendarDay(quote.requested_date)}
        {quote.status !== "rejected" ? <DueBadge date={quote.requested_date} today={today} /> : null}
        {quote.rush_percent ? <p className="text-xs text-notice">Rush +{quote.rush_percent}%</p> : null}
      </td>
      <td className="whitespace-nowrap">{updated(entry.at)}</td>
      <td className="text-sm">{step ? step.text : ""}</td>
      <td className="text-center">
        <Link href={href} className="deco-link" aria-label={`${quote.status === "awaiting-approval" ? "Review" : "Open"} ${jobTitle(quote)}`}>
          {quote.status === "awaiting-approval" ? "Review" : "View"}
        </Link>
      </td>
    </tr>
  );
}

/** A paid invoice on the Paid tab, as the standard queue lists it. */
function InvoiceRowView({ entry, today }: { entry: Extract<QuoteEntry, { kind: "invoice" }>; today: string }) {
  const { invoice } = entry;
  const href = `/admin/invoices/${invoice.id}`;
  const goods = invoice.items.filter((item) => item.kind === "item");
  const isoDeadline = invoice.deadline !== null && /^\d{4}-\d{2}-\d{2}$/.test(invoice.deadline);
  return (
    <tr>
      <td>
        <Link href={href} className="deco-link font-medium">
          {goods.length === 0 ? `Invoice ${invoice.number}` : goods.map((item) => `${item.quantity} ${item.description}`).join(", ")}
        </Link>
        <p className="text-sm text-slate">
          Invoice {invoice.number} · {invoice.paid_note ? invoice.paid_note : "paid through Stripe"}
        </p>
      </td>
      <td>
        <p>{invoice.customer_name ?? "No name on file"}</p>
        {invoice.customer_company ? <p className="text-sm text-slate">{invoice.customer_company}</p> : null}
      </td>
      <td className="whitespace-nowrap">{invoice.customer_phone ?? "N/A"}</td>
      <td>
        <DecoStatus tone="green">Paid</DecoStatus>
      </td>
      <td className="text-right whitespace-nowrap tabular-nums">{entry.totalCents === null ? "Not set" : formatCents(entry.totalCents)}</td>
      <td className="whitespace-nowrap">
        {invoice.deadline ? (isoDeadline ? calendarDay(invoice.deadline) : invoice.deadline) : "Not given"}
        {isoDeadline ? <DueBadge date={invoice.deadline} today={today} /> : null}
      </td>
      <td className="whitespace-nowrap">{updated(entry.at)}</td>
      <td />
      <td className="text-center">
        <Link href={href} className="deco-link" aria-label={`Open invoice ${invoice.number}`}>
          View
        </Link>
      </td>
    </tr>
  );
}
