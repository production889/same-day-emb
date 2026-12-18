import type { Metadata } from "next";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import { requireAdmin } from "@/server/auth";
import {
  QUOTE_STATUSES,
  countQuotesByStatus,
  listQuotes,
  type QuoteRow,
  type QuoteStatus,
} from "@/server/db";
import { formatCents, totals } from "@/domain/invoice";
import {
  listPaidInvoicesForPaidTab,
  toDraft,
  type InvoiceRow,
} from "@/server/invoice-db";
import { syncRecentPayments } from "@/server/payments";

import { signOutAction } from "./actions";
import { AdminTabs } from "./admin-tabs";
import {
  STATUS_BADGE_CLASSES,
  STATUS_LABELS,
  calendarDay,
  decorationLine,
  jobTitle,
  money,
} from "./format";

export const metadata: Metadata = { title: "Quotes" };

const ROW_GRID =
  "grid grid-cols-[1.4fr_1.7fr_0.9fr_1.1fr_1fr_0.7fr] items-center gap-4 px-6";

export default async function AdminQuotesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; notice?: string }>;
}) {
  const user = await requireAdmin();
  const { status: requested, notice } = await searchParams;
  const deletedNotice = notice === "deleted";
  const status: QuoteStatus =
    QUOTE_STATUSES.find((option) => option === requested) ??
    "awaiting-approval";
  // Pick up Stripe payments made since the last visit, so the Paid tab is right without opening each quote.
  await syncRecentPayments();
  const [counts, quotes, paidInvoices] = await Promise.all([
    countQuotesByStatus(),
    listQuotes(status),
    status === "paid" ? listPaidInvoicesForPaidTab() : Promise.resolve([]),
  ]);
  // On the Paid tab, paid quotes and paid invoices are listed together, most recently paid first.
  const entries: Array<
    | { kind: "quote"; quote: QuoteRow; at: string }
    | { kind: "invoice"; invoice: InvoiceRow; at: string }
  > = [
    ...quotes.map((quote) => ({
      kind: "quote" as const,
      quote,
      at: quote.paid_at ?? quote.updated_at,
    })),
    ...paidInvoices.map((invoice) => ({
      kind: "invoice" as const,
      invoice,
      at: invoice.paid_at ?? invoice.updated_at,
    })),
  ];
  if (status === "paid") entries.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  return (
    <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display-type text-title">Quotes</h1>
          <p className="mt-2 text-slate">
            Every chat on the site lands here. Approve or reject each one.
          </p>
          {deletedNotice ? (
            <p role="status" className="mt-3 font-semibold text-lime">
              Request deleted.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-3">
          {user.role === "owner" ? (
            <Link
              href="/admin/review"
              className={buttonVariants({ size: "md", variant: "outline" })}
            >
              Conversation review
            </Link>
          ) : (
            <p className="self-center text-sm text-slate">Signed in as {user.name}</p>
          )}
          <form action={signOutAction}>
            <Button type="submit" variant="outline" size="md">
              Sign out
            </Button>
          </form>
        </div>
      </div>

      <AdminTabs active={status} counts={counts} />

      <div className="mt-5 overflow-x-auto rounded-2xl border border-line bg-charcoal">
        <div className="min-w-[58rem]">
          <div
            className={`${ROW_GRID} border-b border-line py-3.5 text-xs font-semibold tracking-wider text-slate uppercase`}
          >
            <span>Customer</span>
            <span>Job</span>
            <span>Needed by</span>
            <span>Estimate</span>
            <span>Status</span>
            <span>Action</span>
          </div>

          {entries.length === 0 ? (
            <p className="px-6 py-10 text-slate">Nothing here yet.</p>
          ) : (
            entries.map((entry) =>
              entry.kind === "invoice" ? (
                <InvoiceRowView
                  key={`invoice-${entry.invoice.id}`}
                  invoice={entry.invoice}
                />
              ) : (
                <QuoteRowView key={entry.quote.id} quote={entry.quote} />
              ),
            )
          )}
        </div>
      </div>
    </div>
  );
}

function QuoteRowView({ quote }: { quote: QuoteRow }) {
  return (
    <div className={`${ROW_GRID} border-b border-line py-4 last:border-b-0`}>
      <div className="min-w-0">
        <p className="truncate font-semibold">
          {quote.customer_name ?? "No name yet"}
        </p>
        <p className="truncate text-sm text-slate">
          {quote.customer_email ??
            quote.customer_phone ??
            "No contact info yet"}
        </p>
      </div>
      <div className="min-w-0">
        <p className="truncate font-semibold">{jobTitle(quote)}</p>
        <p className="truncate text-sm text-slate">{decorationLine(quote)}</p>
      </div>
      <div>
        <p className="font-semibold">{calendarDay(quote.requested_date)}</p>
        {quote.rush_percent ? (
          <p className="text-sm text-notice">Rush +{quote.rush_percent}%</p>
        ) : null}
      </div>
      <div>
        {quote.final_total !== null ? (
          <p className="font-semibold">{money(quote.final_total)} final</p>
        ) : quote.total_low !== null ? (
          <p className="font-semibold">
            {money(quote.total_low)} to {money(quote.total_high)}
          </p>
        ) : (
          <p className="text-slate">Not enough detail</p>
        )}
      </div>
      <div>
        <span
          className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold ${STATUS_BADGE_CLASSES[quote.status]}`}
        >
          {STATUS_LABELS[quote.status]}
        </span>
      </div>
      <div>
        <Link
          href={`/admin/quotes/${quote.id}`}
          className={buttonVariants({
            size: "md",
            variant:
              quote.status === "awaiting-approval" ? "default" : "outline",
          })}
        >
          {quote.status === "awaiting-approval" ? "Review" : "Open"}
        </Link>
      </div>
    </div>
  );
}

/** A paid invoice on the Paid tab: a walk-in or other invoice made by hand, or one whose quote isn't marked paid. */
function InvoiceRowView({ invoice }: { invoice: InvoiceRow }) {
  const goods = invoice.items.filter((item) => item.kind === "item");
  const total =
    invoice.amount_paid_cents ??
    invoice.total_cents ??
    totals(toDraft(invoice)).totalCents;
  return (
    <div className={`${ROW_GRID} border-b border-line py-4 last:border-b-0`}>
      <div className="min-w-0">
        <p className="truncate font-semibold">
          {invoice.customer_name ?? "No name on file"}
        </p>
        <p className="truncate text-sm text-slate">
          {invoice.customer_email ??
            invoice.customer_phone ??
            "No contact info"}
        </p>
      </div>
      <div className="min-w-0">
        <p className="truncate font-semibold">
          {goods.length === 0
            ? "No lines"
            : goods
                .map((item) => `${item.quantity} ${item.description}`)
                .join(", ")}
        </p>
        <p className="truncate text-sm text-slate">
          Invoice {invoice.number}
          {invoice.paid_note
            ? ` · ${invoice.paid_note}`
            : " · paid through Stripe"}
        </p>
      </div>
      <div>
        <p className="font-semibold">
          {invoice.deadline
            ? /^\d{4}-\d{2}-\d{2}$/.test(invoice.deadline)
              ? calendarDay(invoice.deadline)
              : invoice.deadline
            : "Not given"}
        </p>
      </div>
      <div>
        <p className="font-semibold">
          {total === null ? "Not set" : `${formatCents(total)} paid`}
        </p>
      </div>
      <div>
        <span
          className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold ${STATUS_BADGE_CLASSES.paid}`}
        >
          Paid · invoice
        </span>
      </div>
      <div>
        <Link
          href={`/admin/invoices/${invoice.id}`}
          className={buttonVariants({ size: "md", variant: "outline" })}
        >
          Open
        </Link>
      </div>
    </div>
  );
}
