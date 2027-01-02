import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Search } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCents, totals } from "@/domain/invoice";
import { businessToday } from "@/domain/pricing";
import { agentPrice } from "@/server/agent-api";
import { currentUser, requireAdmin } from "@/server/auth";
import { QUOTE_STATUSES, countQuotesByStatus, listQuotes, type QuoteRow, type QuoteStatus } from "@/server/db";
import { listPaidInvoicesForPaidTab, toDraft, type InvoiceRow } from "@/server/invoice-db";
import { syncRecentPayments } from "@/server/payments";
import { isStripeConfigured } from "@/server/stripe";
import { personKey, taggedConversations } from "@/server/team-notes";

import { AdminShell } from "./admin-shell";
import { DecoQuotesListing, type QuoteEntry } from "./deco/quotes-listing";
import { STATUS_LABELS, calendarDay, decorationLine, jobTitle, money } from "./format";
import { DueBadge } from "./due-badge";
import { QueueSkeleton } from "./queue-skeleton";
import { QuoteStatusTabs } from "./quote-status-tabs";
import { backOfficeView } from "./view";
import {
  DUE_FILTERS,
  DUE_FILTER_LABELS,
  SORTS,
  SORT_LABELS,
  applyQueue,
  isFiltered,
  nextStep,
  listPrice,
  quoteKeys,
  readQueueQuery,
  type QueueKeys,
  type QueueQuery,
} from "./quote-queue";

export const metadata: Metadata = { title: "Quotes" };

/** listQuotes returns at most this many rows per status, most recently updated first. */
const LIST_LIMIT = 200;

const EMPTY: Record<QuoteStatus, string> = {
  "awaiting-approval": "Nothing is waiting for approval. A request lands here when a customer finishes their chat.",
  "in-progress": "No chats are in progress right now.",
  approved: "No approved quotes are waiting for payment.",
  paid: "No paid orders yet.",
  rejected: "No rejected requests.",
};

type Entry = { kind: "quote"; quote: QuoteRow; at: string } | { kind: "invoice"; invoice: InvoiceRow; at: string };

const selectClass =
  "h-10 w-full rounded-lg border border-line-strong bg-raised/60 px-3 text-sm text-foreground sm:w-auto";

export default async function AdminQuotesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; notice?: string; q?: string; sort?: string; due?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const status: QuoteStatus = QUOTE_STATUSES.find((option) => option === params.status) ?? "awaiting-approval";
  const query = readQueueQuery(params);
  if ((await backOfficeView()) === "deco") {
    return (
      <AdminShell active="quotes">
        {params.notice === "deleted" ? (
          <p role="status" className="px-4 pt-4 text-sm font-medium">
            Request deleted.
          </p>
        ) : null}
        <Suspense key={`${status}-${query.q}-${query.due}-${query.sort}`} fallback={<QueueSkeleton />}>
          <Queue status={status} query={query} deco />
        </Suspense>
      </AdminShell>
    );
  }
  return (
    <AdminShell active="quotes">
      <div className="mx-auto max-w-6xl px-5 py-8 md:px-8 lg:py-10">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Quotes</h1>
          <p className="mt-1 text-sm text-slate">Requests from the website chat, texts and your assistant. Open one to price, approve or follow up.</p>
          {params.notice === "deleted" ? (
            <p role="status" className="mt-3 text-sm font-medium text-foreground">
              Request deleted.
            </p>
          ) : null}
        </header>

        <Suspense key={`${status}-${query.q}-${query.due}-${query.sort}`} fallback={<QueueSkeleton />}>
          <Queue status={status} query={query} />
        </Suspense>
      </div>
    </AdminShell>
  );
}

/** The status tabs, search and list. Loaded after the page has checked sign-in, behind a skeleton. */
async function Queue({ status, query, deco = false }: { status: QuoteStatus; query: QueueQuery; deco?: boolean }) {
  const today = businessToday();
  // Pick up Stripe payments made since the last visit, so the Paid tab is right without opening each quote.
  await syncRecentPayments();
  const [counts, quotes, paidInvoices] = await Promise.all([
    countQuotesByStatus(),
    listQuotes(status),
    status === "paid" ? listPaidInvoicesForPaidTab() : Promise.resolve([]),
  ]);
  const paymentLinks = isStripeConfigured();

  // On the Paid tab, paid quotes and paid invoices are listed together.
  const entries: Entry[] = [
    ...quotes.map((quote) => ({ kind: "quote" as const, quote, at: status === "paid" ? (quote.paid_at ?? quote.updated_at) : quote.updated_at })),
    ...paidInvoices.map((invoice) => ({ kind: "invoice" as const, invoice, at: invoice.paid_at ?? invoice.updated_at })),
  ];
  // Jr's draft total only fills in the approval form. The list shows it, and sorts by it, so the owner sees what to check.
  const draftTotals = new Map(quotes.map((quote) => [quote.id, agentPrice(quote)?.total ?? null]));
  const draftOf = (quote: QuoteRow) => draftTotals.get(quote.id) ?? null;
  const keysOf = (entry: Entry): QueueKeys => (entry.kind === "quote" ? { ...quoteKeys(entry.quote, draftOf(entry.quote)), updatedAt: entry.at } : invoiceKeys(entry.invoice, entry.at));
  const shown = applyQueue(entries, keysOf, query, today);
  const filtered = isFiltered(query);
  const statusLabel = STATUS_LABELS[status].toLowerCase();

  if (deco) {
    const user = await currentUser();
    const waiting = user ? (await taggedConversations(personKey(user))).length : 0;
    return (
      <DecoQuotesListing
        status={status}
        counts={counts}
        waiting={waiting}
        entries={entries.map(withTotal)}
        shown={shown.map(withTotal)}
        query={query}
        filtered={filtered}
        draftOf={draftOf}
        today={today}
        paymentLinks={paymentLinks}
        limitNote={quotes.length >= LIST_LIMIT ? `Only the ${LIST_LIMIT} most recently updated quotes are searched.` : ""}
        emptyText={EMPTY[status]}
      />
    );
  }

  return (
    <>
        <QuoteStatusTabs active={status} counts={counts} />

        <form method="get" action="/admin" role="search" aria-label="Search and sort quotes" className="mt-5 grid grid-cols-2 gap-3 sm:flex sm:flex-row sm:flex-wrap sm:items-end">
          <input type="hidden" name="status" value={status} />
          <label className="col-span-2 flex min-w-0 flex-1 flex-col gap-1.5 text-sm text-slate sm:min-w-[16rem]">
            Search
            <span className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
              <Input
                type="search"
                name="q"
                defaultValue={query.q}
                maxLength={80}
                placeholder="Customer, email, phone or product"
                autoComplete="off"
                className="h-10 rounded-lg border-line-strong bg-raised/60 pl-9 text-sm text-foreground"
              />
            </span>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm text-slate">
            Due date
            <select name="due" defaultValue={query.due} className={selectClass}>
              {DUE_FILTERS.map((due) => (
                <option key={due} value={due}>
                  {DUE_FILTER_LABELS[due]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm text-slate">
            Sort by
            <select name="sort" defaultValue={query.sort} className={selectClass}>
              {SORTS.map((sort) => (
                <option key={sort} value={sort}>
                  {SORT_LABELS[sort]}
                </option>
              ))}
            </select>
          </label>
          <div className="col-span-2 flex gap-2">
            <button type="submit" className={buttonVariants({ variant: "secondary", size: "md" })}>
              Apply
            </button>
            {filtered ? (
              <Link href={`/admin?status=${status}`} className={buttonVariants({ variant: "ghost", size: "md" })}>
                Clear
              </Link>
            ) : null}
          </div>
        </form>

        <p className="mt-4 text-sm text-slate" aria-live="polite">
          {filtered ? `${shown.length} of ${entries.length} ${statusLabel} match.` : `${entries.length} ${statusLabel}.`}
          {quotes.length >= LIST_LIMIT ? ` Only the ${LIST_LIMIT} most recently updated quotes are searched.` : ""}
        </p>

        {shown.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-line px-6 py-12 text-center">
            <p className="font-medium">{filtered ? "No quotes match these filters." : EMPTY[status]}</p>
            {filtered ? (
              <Link href={`/admin?status=${status}`} className="mt-3 inline-block text-sm font-medium text-foreground underline underline-offset-4 hover:text-lime">
                Clear search and filters
              </Link>
            ) : null}
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-charcoal">
            {shown.map((entry) =>
              entry.kind === "invoice" ? (
                <InvoiceItem key={`invoice-${entry.invoice.id}`} invoice={entry.invoice} today={today} />
              ) : (
                <QuoteItem key={entry.quote.id} quote={entry.quote} draftTotal={draftOf(entry.quote)} today={today} paymentLinks={paymentLinks} />
              ),
            )}
          </ul>
        )}
    </>
  );
}

const ROW = "grid gap-x-6 gap-y-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_9.5rem_9rem] xl:grid-cols-[minmax(0,1fr)_10rem_10rem_13rem] md:items-start";

function QuoteItem({ quote, draftTotal, today, paymentLinks }: { quote: QuoteRow; draftTotal: number | null; today: string; paymentLinks: boolean }) {
  const href = `/admin/quotes/${quote.id}`;
  const step = nextStep(quote, paymentLinks);
  const contact = [quote.customer_email, quote.customer_phone].filter(Boolean).join(" · ");
  const price = listPrice(quote, draftTotal);
  return (
    <li className={ROW}>
      <div className="min-w-0">
        <Link href={href} className="font-semibold leading-snug break-words hover:underline">
          {jobTitle(quote)}
        </Link>
        <p className="mt-0.5 text-sm text-slate">{decorationLine(quote)}</p>
        <p className="mt-2 text-sm break-words">
          <span className="font-medium">{quote.customer_name ?? "No name yet"}</span>
          {contact ? <span className="text-slate"> · {contact}</span> : null}
        </p>
      </div>
      <div className="text-sm">
        <p className="text-xs text-slate md:sr-only">Needed by</p>
        <p className="font-medium">{calendarDay(quote.requested_date)}</p>
        {quote.status !== "rejected" ? <DueBadge date={quote.requested_date} today={today} /> : null}
        {quote.rush_percent ? <p className="mt-0.5 text-xs text-notice">Rush +{quote.rush_percent}%</p> : null}
      </div>
      <div className="text-sm">
        <p className="text-xs text-slate md:sr-only">Price</p>
        {price.kind === "approved" || price.kind === "draft" ? (
          <>
            <p className="font-medium tabular-nums">{money(price.total)}</p>
            <p className="text-xs text-slate">{price.kind === "approved" ? "Approved price" : "Jr's draft, before tax"}</p>
          </>
        ) : price.kind === "estimate" ? (
          <>
            <p className="font-medium tabular-nums">
              {money(price.low)}–{money(price.high)}
            </p>
            <p className="text-xs text-slate">Starting estimate</p>
          </>
        ) : (
          <p className="text-slate">No estimate</p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-3 xl:col-span-1 xl:flex-col xl:items-end xl:justify-start">
        {step ? (
          <p className={`text-sm xl:text-right ${step.tone === "action" ? "text-foreground" : "text-slate"}`}>
            <span className="sr-only">Next step: </span>
            {step.text}
          </p>
        ) : (
          <span />
        )}
        {/* The title above is the same link, so this one is for the mouse and touch only: one keyboard stop per row. */}
        <Link href={href} tabIndex={-1} aria-hidden="true" className={buttonVariants({ variant: "outline", size: "sm" })}>
          {quote.status === "awaiting-approval" ? "Review" : "Open"}
        </Link>
      </div>
    </li>
  );
}

/** The invoice's total travels with it into the DecoNetwork-style table, which has no invoice helpers of its own. */
function withTotal(entry: Entry): QuoteEntry {
  return entry.kind === "invoice" ? { ...entry, totalCents: invoiceTotalCents(entry.invoice) } : entry;
}

function invoiceTotalCents(invoice: InvoiceRow): number | null {
  return invoice.amount_paid_cents ?? invoice.total_cents ?? totals(toDraft(invoice)).totalCents;
}

function invoiceKeys(invoice: InvoiceRow, at: string): QueueKeys {
  const cents = invoiceTotalCents(invoice);
  return {
    searchText: [invoice.customer_name, invoice.customer_company, invoice.customer_email, invoice.customer_phone, invoice.number, ...invoice.items.map((item) => item.description)],
    updatedAt: at,
    createdAt: invoice.created_at,
    due: invoice.deadline,
    value: cents === null ? null : cents / 100,
  };
}

/** A paid invoice on the Paid tab: a walk-in or other invoice made by hand, or one whose quote isn't marked paid. */
function InvoiceItem({ invoice, today }: { invoice: InvoiceRow; today: string }) {
  const href = `/admin/invoices/${invoice.id}`;
  const goods = invoice.items.filter((item) => item.kind === "item");
  const total = invoiceTotalCents(invoice);
  const contact = [invoice.customer_email, invoice.customer_phone].filter(Boolean).join(" · ");
  const isoDeadline = invoice.deadline !== null && /^\d{4}-\d{2}-\d{2}$/.test(invoice.deadline);
  return (
    <li className={ROW}>
      <div className="min-w-0">
        <Link href={href} className="font-semibold leading-snug break-words hover:underline">
          {goods.length === 0 ? `Invoice ${invoice.number}` : goods.map((item) => `${item.quantity} ${item.description}`).join(", ")}
        </Link>
        <p className="mt-0.5 text-sm text-slate">
          Invoice {invoice.number} · {invoice.paid_note ? invoice.paid_note : "paid through Stripe"}
        </p>
        <p className="mt-2 text-sm break-words">
          <span className="font-medium">{invoice.customer_name ?? "No name on file"}</span>
          {contact ? <span className="text-slate"> · {contact}</span> : null}
        </p>
      </div>
      <div className="text-sm">
        <p className="text-xs text-slate md:sr-only">Needed by</p>
        <p className="font-medium">{invoice.deadline ? (isoDeadline ? calendarDay(invoice.deadline) : invoice.deadline) : "Not given"}</p>
        {isoDeadline ? <DueBadge date={invoice.deadline} today={today} /> : null}
      </div>
      <div className="text-sm">
        <p className="text-xs text-slate md:sr-only">Price</p>
        <p className="font-medium tabular-nums">{total === null ? "Not set" : formatCents(total)}</p>
        <p className="text-xs text-slate">Paid</p>
      </div>
      <div className="flex items-center justify-end md:col-span-3 xl:col-span-1 xl:items-start">
        <Link href={href} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label={`Open invoice ${invoice.number}`}>
          Open
        </Link>
      </div>
    </li>
  );
}
