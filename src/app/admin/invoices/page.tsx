import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import { formatCents } from "@/domain/invoice";
import { businessToday } from "@/domain/pricing";
import { requireAdmin } from "@/server/auth";
import { intakeReadiness } from "@/server/email-intake";
import { intakeAddress, intakeLabel } from "@/server/gmail";
import { getIntakeState, listInvoices } from "@/server/invoice-db";
import { syncInvoice } from "@/server/invoicing";
import { LIST_PAGE, searchInvoices, type ListedInvoice } from "@/server/list-search";

import { AdminShell } from "../admin-shell";
import { DueBadge } from "../due-badge";
import { timestamp } from "../format";
import { EmptyState, ListSearch, ListTabs, PageHeader, badgeClass, cardClass, listClass, listHref, pageClass } from "../page-ui";
import { checkEmailAction, createInvoiceAction } from "./actions";
import { DATES, DATE_LABELS, SORTS, SORT_LABELS, STATUSES, STATUS_TABS, dueMatters, invoiceTotal, isFiltered, neededBy, readInvoiceQuery, readLimit, shortMoment, standing } from "./invoice-list";
import { INVOICE_BADGE_CLASSES, INVOICE_STATUS_LABELS, SOURCE_LABELS } from "./labels";

export const metadata: Metadata = { title: "Invoices" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  deleted: "Draft deleted.",
  "intake-done": "Checked the mailbox.",
  "intake-off": "Email intake is not set up, so there was nothing to check.",
  "intake-failed": "The mailbox check failed. Nothing was changed. Try again in a minute.",
  "reminder-sent": "Payment reminder texted to the customer.",
};

type Params = { notice?: string; q?: string; status?: string; date?: string; sort?: string; show?: string };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const query = readInvoiceQuery(params);
  const limit = readLimit(params.show, LIST_PAGE);
  const today = businessToday();
  // Ask Stripe about the most recent unpaid invoices, so Paid shows here without opening each one.
  const before = await listInvoices();
  await Promise.all(before.filter((invoice) => invoice.status === "open").slice(0, 8).map((invoice) => syncInvoice(invoice)));
  const [{ invoices, total, needStaff, counts }, intakeState] = await Promise.all([searchInvoices({ ...query, limit, today }), getIntakeState()]);
  const intake = intakeReadiness();

  const everything = counts.draft + counts.open + counts.paid + counts.void;
  const inTab = query.status === "all" ? everything : counts[query.status];
  const filtered = isFiltered(query);
  const words = (count: number) => `${count} invoice${count === 1 ? "" : "s"}`;
  const tabHref = (status: string) => listHref("/admin/invoices", { status: status === "all" ? null : status, q: query.q, date: query.date === "any" ? null : query.date, sort: query.sort === "action" ? null : query.sort });
  const clearHref = listHref("/admin/invoices", { status: query.status === "all" ? null : query.status });

  return (
    <AdminShell active="invoices">
      <div className={pageClass}>
        <PageHeader title="Invoices" action={<NewInvoiceButton />}>
          Drafts stay here until someone finalizes them. Nothing reaches a customer or Stripe from a draft.
        </PageHeader>
        {params.notice && NOTICES[params.notice] ? (
          <p role="status" className="mt-4 text-sm font-semibold text-lime">
            {NOTICES[params.notice]}
          </p>
        ) : null}

        <ListTabs label="Invoice status" active={query.status} tabs={STATUSES.map((status) => ({ key: status, href: tabHref(status), label: STATUS_TABS[status], count: status === "all" ? everything : counts[status] }))} />
        <ListSearch
          action="/admin/invoices"
          label="Search and sort invoices"
          placeholder="Customer, invoice number, phone or item"
          q={query.q}
          hidden={query.status === "all" ? {} : { status: query.status }}
          filters={[
            { name: "date", label: "Date", value: query.date, options: DATES.map((date) => ({ value: date, label: DATE_LABELS[date] })) },
            { name: "sort", label: "Sort by", value: query.sort, options: SORTS.map((sort) => ({ value: sort, label: SORT_LABELS[sort] })) },
          ]}
          clearHref={filtered ? clearHref : null}
        />

        {everything === 0 ? null : (
          <p className="mt-4 text-sm text-slate" aria-live="polite">
            {query.q !== "" || query.date !== "any" ? `${total} of ${words(inTab)} match.` : `${words(total)}.`}
            {needStaff > 0 ? ` ${needStaff} need${needStaff === 1 ? "s" : ""} something from you.` : ""}
          </p>
        )}

        <div className="mt-3">
          {invoices.length > 0 ? (
            <>
              <InvoiceHeadings />
              <ul className={listClass}>
                {invoices.map((invoice) => (
                  <InvoiceItem key={invoice.id} invoice={invoice} today={today} />
                ))}
              </ul>
              {total > invoices.length ? (
                <p className="mt-4 flex flex-wrap items-center gap-3 text-sm text-slate">
                  Showing {invoices.length} of {total}.
                  {limit < LIST_PAGE * 10 ? (
                    <Link href={listHref("/admin/invoices", { ...params, notice: null, show: String(limit + LIST_PAGE) })} scroll={false} className={buttonVariants({ variant: "outline", size: "md" })}>
                      Show more
                    </Link>
                  ) : (
                    " Search to find the rest."
                  )}
                </p>
              ) : null}
            </>
          ) : everything === 0 ? (
            <EmptyState title="No invoices yet" action={<NewInvoiceButton outline />}>
              Make one by hand, or approve a quote and create the invoice from it.
            </EmptyState>
          ) : query.q !== "" || query.date !== "any" ? (
            <EmptyState
              title="No invoices match."
              action={
                <Link href={clearHref} className={buttonVariants({ variant: "outline", size: "md" })}>
                  Clear search and filters
                </Link>
              }
            >
              Try part of a name, an invoice number, or another date.
            </EmptyState>
          ) : (
            <EmptyState
              title={{ all: "No invoices yet", draft: "No drafts", open: "Nothing is waiting for payment", paid: "No paid invoices yet", void: "No void invoices" }[query.status]}
              action={
                <Link href="/admin/invoices" className={buttonVariants({ variant: "outline", size: "md" })}>
                  See all invoices
                </Link>
              }
            />
          )}
        </div>

        <section aria-labelledby="intake-heading" className={`mt-10 ${cardClass}`}>
          <h2 id="intake-heading" className="font-semibold">
            Orders from email
          </h2>
          {intake.ready ? (
            <>
              <p className="mt-1 text-sm text-slate">
                Reading new mail for {intakeAddress()} under the label &ldquo;{intakeLabel()}&rdquo;. Each order email becomes one unsent draft marked Needs review.
                {intakeState?.last_run_at ? ` Last checked ${timestamp(intakeState.last_run_at)}: ${intakeState.last_result ?? ""}.` : " Not checked yet."}
              </p>
              <form action={checkEmailAction} className="mt-4">
                <Button type="submit" size="md" variant="outline">
                  Check email now
                </Button>
              </form>
            </>
          ) : (
            <p className="mt-1 text-sm text-slate">Not connected. Still needed: {intake.missing.join("; ")}.</p>
          )}
        </section>
      </div>
    </AdminShell>
  );
}

function NewInvoiceButton({ outline = false }: { outline?: boolean }) {
  return (
    <form action={createInvoiceAction}>
      <input type="hidden" name="id" value={randomUUID()} />
      <Button type="submit" size="md" variant={outline ? "outline" : "default"}>
        New invoice
      </Button>
    </form>
  );
}

const ROW = "grid grid-cols-2 gap-x-6 gap-y-3 px-5 lg:grid-cols-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7.5rem_6.5rem_11rem_10rem]";

/** Column names on wide screens. On smaller ones each value carries its own. */
function InvoiceHeadings() {
  return (
    <div aria-hidden="true" className={`${ROW} hidden pb-2 text-sm text-slate xl:grid`}>
      <span>Invoice</span>
      <span>Order</span>
      <span>Needed by</span>
      <span>Total</span>
      <span>Status</span>
      <span>Next step</span>
    </div>
  );
}

const TONES = { late: "text-danger", notice: "text-notice", quiet: "text-slate" } as const;

function InvoiceItem({ invoice, today }: { invoice: ListedInvoice; today: string }) {
  const href = `/admin/invoices/${invoice.id}`;
  const goods = invoice.items.filter((item) => item.kind === "item");
  const total = invoiceTotal(invoice);
  const { when, tone, step, needsStaff, button } = standing(invoice, today);
  return (
    <li className={`${ROW} items-start py-4`}>
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <Link href={href} className="font-semibold break-words hover:underline">
          {invoice.customer_name ?? invoice.customer_company ?? "No customer yet"}
        </Link>
        <p className="mt-0.5 text-sm text-slate">
          No. {invoice.number} · Created {shortMoment(invoice.created_at, today)}
        </p>
      </div>
      <div className="col-span-2 min-w-0 text-sm lg:col-span-1">
        <p className="line-clamp-2 font-medium break-words">{goods.length === 0 ? "No line items yet" : goods.map((item) => `${item.quantity} ${item.description}`).join(", ")}</p>
        <p className="mt-0.5 text-slate">{SOURCE_LABELS[invoice.source]}</p>
      </div>
      <div className="text-sm">
        <p className="text-slate xl:sr-only">Needed by</p>
        <p className="font-medium break-words">{neededBy(invoice.deadline)}</p>
        {dueMatters(invoice) ? <DueBadge date={invoice.deadline} today={today} /> : null}
      </div>
      <div className="text-sm">
        <p className="text-slate xl:sr-only">Total</p>
        <p className={`font-medium tabular-nums ${total === null ? "text-notice" : ""}`}>{invoice.items.length === 0 ? "Not set" : total === null ? "Price not set" : formatCents(total)}</p>
      </div>
      <div className="text-sm">
        <span className={`${badgeClass} ${INVOICE_BADGE_CLASSES[invoice.status]}`}>{INVOICE_STATUS_LABELS[invoice.status]}</span>
        <p className={`mt-1 ${TONES[tone]}`}>{when}</p>
      </div>
      <div className="flex flex-col items-start gap-2 text-sm">
        <p className={needsStaff ? "font-medium" : "text-slate"}>
          <span className="sr-only">Next step: </span>
          {step}
        </p>
        <Link href={`${href}${button.path}`} className={buttonVariants({ size: "md", variant: "outline" })} aria-label={`${button.label}, invoice ${invoice.number}`}>
          {button.label}
        </Link>
        {invoice.status === "open" && button.path !== "/remind" ? (
          <Link href={`${href}/remind`} className="text-slate underline underline-offset-4 hover:text-foreground">
            Text a reminder
          </Link>
        ) : null}
      </div>
    </li>
  );
}
