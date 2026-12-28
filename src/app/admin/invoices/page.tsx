import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowUp, CalendarDays, FileText, Plus, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatCents, totals } from "@/domain/invoice";
import { requireAdmin } from "@/server/auth";
import { intakeReadiness } from "@/server/email-intake";
import { intakeAddress, intakeLabel } from "@/server/gmail";
import { getIntakeState, listInvoices, toDraft } from "@/server/invoice-db";
import { syncInvoice } from "@/server/invoicing";

import { timestamp } from "../format";
import { checkEmailAction, createInvoiceAction } from "./actions";
import { flyButtonClass, flyCardClass } from "./[id]/fly";
import { SOURCE_LABELS } from "./labels";
import {
  LIST_STATUS_CLASSES,
  LIST_STATUS_LABELS,
  balanceCents,
  invoiceMonth,
  isMonthKey,
  listStatus,
  monthKey,
  monthLabel,
  monthSummaries,
  shortMoney,
  type MonthSummary,
} from "./months";
import { AdminShell } from "../admin-shell";

export const metadata: Metadata = { title: "Invoices" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  deleted: "Draft deleted.",
  "intake-done": "Checked the mailbox.",
  "intake-off": "Email intake is not set up, so there was nothing to check.",
  "intake-failed": "The mailbox check failed. Nothing was changed. Try again in a minute.",
  "reminder-sent": "Payment reminder texted to the customer.",
};

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ notice?: string; month?: string; q?: string }> }) {
  await requireAdmin();
  const { notice, month, q } = await searchParams;
  // Ask Stripe about the most recent unpaid invoices, so Paid shows here without opening each one.
  const before = await listInvoices();
  await Promise.all(
    before
      .filter((invoice) => invoice.status === "open")
      .slice(0, 8)
      .map((invoice) => syncInvoice(invoice)),
  );
  const [rows, intakeState] = await Promise.all([listInvoices(), getIntakeState()]);
  const intake = intakeReadiness();

  const now = new Date();
  const invoices = rows.map((invoice) => ({
    ...invoice,
    totalCents: invoice.total_cents ?? totals(toDraft(invoice)).totalCents,
  }));
  const summaries = monthSummaries(invoices, now);
  const selected = isMonthKey(month) ? month : monthKey(now.toISOString());
  const summary = summaries.find((entry) => entry.key === selected) ?? {
    key: selected,
    totalCents: 0,
    paidCents: 0,
    balanceCents: 0,
    changePercent: null,
  };

  const query = q?.trim().toLowerCase() ?? "";
  const shown = query
    ? invoices.filter((invoice) =>
        [invoice.number, invoice.customer_name, invoice.customer_company, invoice.customer_email, ...invoice.items.map((item) => item.description)].some(
          (text) => text?.toLowerCase().includes(query),
        ),
      )
    : invoices.filter((invoice) => invoiceMonth(invoice) === selected);

  return (
    <AdminShell active="invoices">
      <div className="invoice-fly min-h-dvh">
        <div className="mx-auto flex max-w-[55rem] flex-col gap-5 px-4 pt-6 pb-28 md:px-0">
          <header className="grid grid-cols-[3rem_1fr_3rem] items-center">
            <span aria-hidden />
            <h1 className="text-center text-2xl font-semibold">Invoices</h1>
            <details className="group relative">
              <summary
                aria-label="Search invoices"
                className="flex size-12 cursor-pointer list-none items-center justify-center rounded-full bg-charcoal shadow-sm hover:bg-raised [&::-webkit-details-marker]:hidden"
              >
                <Search className="size-5" aria-hidden />
              </summary>
              <form method="get" className="absolute top-14 right-0 z-10 flex w-72 gap-2 rounded-2xl bg-charcoal p-3 shadow-lg">
                <input
                  type="search"
                  name="q"
                  defaultValue={q ?? ""}
                  placeholder="Customer, number or item"
                  aria-label="Search invoices"
                  className="h-10 min-w-0 flex-1 rounded-full border border-line bg-raised px-4 text-sm"
                />
                <Button type="submit" size="md">
                  Find
                </Button>
              </form>
            </details>
          </header>

          {notice && NOTICES[notice] ? (
            <p role="status" className="rounded-xl bg-lime/10 px-4 py-3 text-center font-semibold text-lime">
              {NOTICES[notice]}
            </p>
          ) : null}

          {query ? (
            <div className="flex items-center justify-center gap-3">
              <p className="text-slate">
                {shown.length} {shown.length === 1 ? "invoice" : "invoices"} matching &ldquo;{q}&rdquo;
              </p>
              <Link
                href={`/admin/invoices?month=${selected}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-charcoal px-4 text-sm font-semibold shadow-sm hover:bg-raised"
              >
                <X className="size-4" aria-hidden />
                Clear
              </Link>
            </div>
          ) : (
            <>
              <div className="flex justify-center">
                <span className="inline-flex h-9 items-center gap-2 rounded-full bg-charcoal px-4 text-sm font-semibold shadow-sm">
                  <CalendarDays className="size-4" aria-hidden />
                  {monthLabel(selected, "long")}
                </span>
              </div>

              {/* Newest month first, laid out right to left, so the strip opens on this month. */}
              <nav aria-label="Months" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
                <ul className="flex flex-row-reverse gap-1.5 pb-1">
                  {[...summaries].reverse().map((entry) => (
                    <li key={entry.key} className="shrink-0">
                      <MonthCard entry={entry} selected={entry.key === selected} />
                    </li>
                  ))}
                </ul>
              </nav>

              <div className="text-center">
                <p className="text-4xl font-semibold tabular-nums">
                  {formatCents(summary.totalCents).slice(0, -3)}
                  <span className="text-xl">{formatCents(summary.totalCents).slice(-3)}</span>
                </p>
                <p className="mt-1 text-sm text-slate">
                  Balance due:{" "}
                  <span className={summary.balanceCents > 0 ? "font-semibold text-danger" : "font-semibold"}>{formatCents(summary.balanceCents)}</span>
                </p>
              </div>
            </>
          )}

          <ul
            className="flex flex-col rounded-2xl bg-charcoal/80 py-1 shadow-sm"
            aria-label={query ? "Matching invoices" : `Invoices for ${monthLabel(selected, "long")}`}
          >
            {shown.length === 0 ? (
              <li className="px-5 py-10 text-center text-slate">{query ? "No invoices match." : "No invoices this month."}</li>
            ) : (
              shown.map((invoice) => {
                const status = listStatus(invoice, now);
                const owed = balanceCents(invoice);
                return (
                  <li key={invoice.id} className="flex items-center gap-3 px-3">
                    <Link href={`/admin/invoices/${invoice.id}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-2.5 hover:bg-raised/60">
                      <span className="flex size-[2.125rem] shrink-0 items-center justify-center rounded-full bg-raised text-slate">
                        <FileText className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{invoice.customer_name ?? invoice.customer_company ?? "No customer yet"}</span>
                        <span className="block truncate text-[0.6875rem] text-slate">
                          INV{invoice.number}
                          {invoice.status === "draft" ? ` · ${SOURCE_LABELS[invoice.source]}` : ""}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end">
                        <span className="text-sm font-medium tabular-nums">
                          {invoice.totalCents === null ? "Price not set" : formatCents(invoice.totalCents)}
                        </span>
                        <span className="flex gap-2 text-[0.6875rem] font-medium">
                          {invoice.status === "draft" && invoice.needs_review ? <span className="text-notice">Needs review</span> : null}
                          <span className={LIST_STATUS_CLASSES[status]}>
                            {LIST_STATUS_LABELS[status]}
                            {owed > 0 && invoice.totalCents !== null && owed < invoice.totalCents ? ` · ${formatCents(owed)} left` : ""}
                          </span>
                        </span>
                      </span>
                    </Link>
                    {invoice.status === "open" ? (
                      <Link
                        href={`/admin/invoices/${invoice.id}/remind`}
                        className="hidden h-7 shrink-0 items-center rounded-full border border-line-strong px-3 text-xs font-medium hover:border-lime hover:text-lime sm:inline-flex"
                      >
                        Text reminder
                      </Link>
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>

          <section aria-labelledby="intake-heading" className={flyCardClass}>
            <h2 id="intake-heading" className="font-semibold">
              Orders from email
            </h2>
            {intake.ready ? (
              <>
                <p className="mt-1 text-sm text-slate">
                  Reading new mail for {intakeAddress()} under the label &ldquo;
                  {intakeLabel()}&rdquo;. Each order email becomes one unsent draft marked Needs review.
                  {intakeState?.last_run_at ? ` Last checked ${timestamp(intakeState.last_run_at)}: ${intakeState.last_result ?? ""}.` : " Not checked yet."}
                </p>
                <form action={checkEmailAction} className="mt-3">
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

        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 bg-linear-to-t from-background via-background/90 to-transparent pt-8 pb-4 lg:left-60">
          <form action={createInvoiceAction} className="pointer-events-auto mx-auto max-w-[55rem] px-4 md:px-0">
            <input type="hidden" name="id" value={randomUUID()} />
            <button type="submit" className={`${flyButtonClass} h-10 text-sm tracking-wide uppercase shadow-lg`}>
              <Plus className="size-4" aria-hidden />
              Create invoice
            </button>
          </form>
        </div>
      </div>
    </AdminShell>
  );
}

function MonthCard({ entry, selected }: { entry: MonthSummary; selected: boolean }) {
  const paidShare = entry.totalCents > 0 ? Math.min(1, entry.paidCents / entry.totalCents) : 0;
  const circumference = 2 * Math.PI * 8;
  return (
    <Link
      href={`/admin/invoices?month=${entry.key}`}
      aria-current={selected ? "page" : undefined}
      className={`flex h-[4.25rem] w-[9.25rem] flex-col justify-center gap-1.5 rounded-xl px-3 ${selected ? "bg-charcoal shadow-md ring-1 ring-lime/40" : "bg-charcoal/60 hover:bg-charcoal"}`}
    >
      <span className="flex items-center justify-between text-[0.8125rem] text-slate">
        {monthLabel(entry.key)}
        <svg viewBox="0 0 20 20" className="size-[1.375rem] -rotate-90" aria-label={`${Math.round(paidShare * 100)}% paid`} role="img">
          <circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.5" className="stroke-line" />
          {paidShare > 0 ? (
            <circle
              cx="10"
              cy="10"
              r="8"
              fill="none"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={`${paidShare * circumference} ${circumference}`}
              className="stroke-emerald-600"
            />
          ) : null}
        </svg>
      </span>
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-[0.9375rem] font-semibold tabular-nums">{shortMoney(entry.totalCents)}</span>
        {entry.changePercent === null ? null : (
          <span className={`inline-flex items-center text-xs font-semibold ${entry.changePercent >= 0 ? "text-emerald-700" : "text-danger"}`}>
            {entry.changePercent >= 0 ? <ArrowUp className="size-3" aria-label="up" /> : <ArrowDown className="size-3" aria-label="down" />}
            {Math.abs(entry.changePercent)}%
          </span>
        )}
      </span>
    </Link>
  );
}
