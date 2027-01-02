import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowUp, CalendarDays, FileText, Plus, RotateCcw, Search, SlidersHorizontal, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatCents, totals } from "@/domain/invoice";
import { requireAdmin } from "@/server/auth";
import { intakeReadiness } from "@/server/email-intake";
import { intakeAddress, intakeLabel } from "@/server/gmail";
import { getIntakeState, listDeletedInvoices, listInvoices, toDraft } from "@/server/invoice-db";
import { syncInvoice } from "@/server/invoicing";

import { timestamp } from "../format";
import { checkEmailAction, createInvoiceAction, removeInvoiceAction, restoreInvoiceAction, setInvoiceListViewAction } from "./actions";
import { LIST_GROUP_LABELS, LIST_GROUPS, STATUS_FILTER_LABELS, STATUS_FILTERS, isFiltered, listView } from "./list-view";
import { TrashButton } from "./trash-button";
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
  groupInvoices,
  groupLabel,
  matchesStatus,
  orderDueLabel,
  orderedLabel,
  paymentDueLabel,
  shortMoney,
  type MonthSummary,
} from "./months";
import { AdminShell } from "../admin-shell";
import { DecoSheet, DecoActions, DecoFooter, DecoStatus, type DecoTone } from "../deco/listing";
import { backOfficeView } from "../view";

export const metadata: Metadata = { title: "Invoices" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  deleted: "Draft deleted.",
  "remove-deleted": "Draft deleted.",
  "remove-hidden": "Invoice deleted. Any payment stays recorded in Stripe. To undo, use Deleted invoices at the bottom of this page.",
  "remove-voided-and-hidden": "Invoice voided in Stripe, so it can no longer be paid, and deleted. To see it again, use Deleted invoices at the bottom of this page.",
  "remove-not-found": "That invoice was already deleted.",
  "remove-stripe-failed": "Stripe did not void the invoice, so it was not deleted and the customer can still pay it. Try again in a minute.",
  "delete-confirm": "Nothing was deleted: confirm the question to delete an invoice.",
  "intake-done": "Checked the mailbox.",
  "intake-off": "Email intake is not set up, so there was nothing to check.",
  "intake-failed": "The mailbox check failed. Nothing was changed. Try again in a minute.",
  "reminder-sent": "Payment reminder texted to the customer.",
};

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; month?: string; q?: string; deleted?: string; filters?: string }>;
}) {
  await requireAdmin();
  const { notice, month, q, deleted, filters } = await searchParams;
  if (deleted === "1") return <DeletedInvoices />;
  // Ask Stripe about the most recent unpaid invoices, so Paid shows here without opening each one.
  const before = await listInvoices();
  await Promise.all(
    before
      .filter((invoice) => invoice.status === "open")
      .slice(0, 8)
      .map((invoice) => syncInvoice(invoice)),
  );
  const [rows, intakeState, cookieStore] = await Promise.all([listInvoices(), getIntakeState(), cookies()]);
  const view = listView((name) => cookieStore.get(name)?.value);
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
  // Before the status filter: what the search or the month holds.
  const inScope = (
    query
      ? invoices.filter((invoice) =>
          [invoice.number, invoice.customer_name, invoice.customer_company, invoice.customer_email, ...invoice.items.map((item) => item.description)].some(
            (text) => text?.toLowerCase().includes(query),
          ),
        )
      : invoices.filter((invoice) => invoiceMonth(invoice) === selected)
  );
  const shown = inScope.filter((invoice) => matchesStatus(listStatus(invoice, now), view.status));
  const groups = groupInvoices(shown, view.group);
  const back = { month: query ? "" : selected, q: q ?? "" };
  const statusWord = view.status === "all" ? "" : `${STATUS_FILTER_LABELS[view.status].toLowerCase()} `;

  // The DecoNetwork-style view: the same invoices, search, filters and buttons, laid out like Business Hub's Orders listing.
  // Group by, Text reminders and Order & due dates are the same remembered choices as on the standard page.
  if ((await backOfficeView()) === "deco") {
    const flat = groups.flatMap((section) => section.invoices);
    const columns = view.details ? 11 : 9;
    return (
      <AdminShell active="invoices">
        <div className="deco-page">
          <div className="min-w-0">
            <h1 className="sr-only">Invoices</h1>
            {notice && NOTICES[notice] ? (
              <p role="status" className="mb-3 font-semibold text-lime">
                {NOTICES[notice]}
              </p>
            ) : null}
            <div className="deco-toolbar">
              {/* Status is remembered per browser, as on the standard page, so each tab is a small form. */}
              <nav aria-label="Invoice status">
                <ul className="deco-tabs">
                  {STATUS_FILTERS.map((option) => (
                    <li key={option}>
                      <form action={setInvoiceListViewAction}>
                        <input type="hidden" name="setting" value="status" />
                        <input type="hidden" name="value" value={option} />
                        {back.month ? <input type="hidden" name="month" value={back.month} /> : null}
                        {back.q ? <input type="hidden" name="q" value={back.q} /> : null}
                        <button type="submit" aria-pressed={view.status === option} className="deco-tab aria-pressed:bg-white aria-pressed:font-semibold">
                          {STATUS_FILTER_LABELS[option]}
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              </nav>
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <form action={createInvoiceAction}>
                  <input type="hidden" name="id" value={randomUUID()} />
                  <button type="submit" className="deco-button">
                    <Plus className="size-4" aria-hidden />
                    Create invoice
                  </button>
                </form>
              </div>
            </div>
            <form id="deco-invoice-filters" method="get" action="/admin/invoices" role="search" aria-label="Search invoices" />
            <DecoSheet label="Invoices table">
              <table className="deco-table deco-table-compact min-w-[56rem]">
                <caption className="sr-only">{query ? `Invoices matching ${q}` : `Invoices, ${monthLabel(selected, "long")}`}</caption>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Source</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Company</th>
                    <th scope="col">Phone</th>
                    <th scope="col">Status</th>
                    <th scope="col">Value</th>
                    <th scope="col">Outstanding</th>
                    {view.details ? (
                      <>
                        <th scope="col">Order date</th>
                        <th scope="col">Needed by</th>
                      </>
                    ) : null}
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                  <tr className="deco-filter-row">
                    <th colSpan={5}>
                      <label>
                        <span className="sr-only">Search customer, number or item</span>
                        <input type="search" name="q" form="deco-invoice-filters" defaultValue={q ?? ""} placeholder="Customer, number or item" className="deco-input" />
                      </label>
                    </th>
                    <th colSpan={view.details ? 3 : 1} />
                    <th colSpan={3}>
                      <div className="flex items-center gap-2">
                        <label className="min-w-0 flex-1">
                          <span className="sr-only">Month</span>
                          <select name="month" form="deco-invoice-filters" defaultValue={selected} className="deco-input">
                            {summaries.map((entry) => (
                              <option key={entry.key} value={entry.key}>
                                {monthLabel(entry.key, "long")}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button type="submit" form="deco-invoice-filters" className="deco-button shrink-0 justify-center">
                          Search
                        </button>
                      </div>
                    </th>
                  </tr>
                </thead>
                {flat.length === 0 ? (
                  <tbody>
                    <tr>
                      <td colSpan={columns} className="py-10 text-center">
                        {query ? `No ${statusWord}invoices match.` : `No ${statusWord}invoices this month.`}
                      </td>
                    </tr>
                  </tbody>
                ) : (
                  groups.map((section) => (
                    <tbody key={section.key}>
                      <tr className="deco-group-row">
                        <th scope="colgroup" colSpan={columns}>
                          <span className="flex items-baseline justify-between gap-3">
                            <span>{groupLabel(section.key, view.group, now)}</span>
                            <span className="font-normal text-slate tabular-nums">
                              {section.invoices.length} {section.invoices.length === 1 ? "invoice" : "invoices"} · {formatCents(section.totalCents)}
                            </span>
                          </span>
                        </th>
                      </tr>
                      {section.invoices.map((invoice) => {
                        const status = listStatus(invoice, now);
                        const owed = balanceCents(invoice);
                        const due = view.details ? orderDueLabel(invoice.deadline, now, invoice.status === "void") : null;
                        const payBy = view.details ? paymentDueLabel(invoice, now) : null;
                        return (
                          <tr key={invoice.id}>
                            <td className="whitespace-nowrap">
                              <Link href={`/admin/invoices/${invoice.id}`} className="deco-link">
                                INV{invoice.number}
                              </Link>
                            </td>
                            <td className="text-sm">{SOURCE_LABELS[invoice.source]}</td>
                            <td>{invoice.customer_name ?? "No customer yet"}</td>
                            <td>{invoice.customer_company ?? ""}</td>
                            <td className="whitespace-nowrap">{invoice.customer_phone ?? ""}</td>
                            <td>
                              <DecoStatus tone={DECO_TONES[status]}>{LIST_STATUS_LABELS[status]}</DecoStatus>
                              {invoice.status === "draft" && invoice.needs_review ? <p className="text-xs font-semibold text-notice">Needs review</p> : null}
                            </td>
                            <td className="text-right whitespace-nowrap tabular-nums">{invoice.totalCents === null ? "Price not set" : formatCents(invoice.totalCents)}</td>
                            <td className="text-right whitespace-nowrap tabular-nums">{invoice.status === "draft" || invoice.status === "void" ? "" : formatCents(owed)}</td>
                            {view.details ? (
                              <>
                                <td className="text-sm whitespace-nowrap">{orderedLabel(invoice.created_at, now)}</td>
                                <td className="text-sm">
                                  <span className={due?.soon ? "font-semibold text-danger" : ""}>{due ? due.text : "No due date"}</span>
                                  {payBy ? <span className="block text-xs text-slate">{payBy}</span> : null}
                                </td>
                              </>
                            ) : null}
                            <td>
                              <div className="flex items-center justify-end gap-2">
                                {view.reminders && invoice.status === "open" ? (
                                  <Link href={`/admin/invoices/${invoice.id}/remind`} className="deco-link text-sm whitespace-nowrap">
                                    Text reminder
                                  </Link>
                                ) : null}
                                <TrashButton
                                  id={invoice.id}
                                  label={`invoice INV${invoice.number}`}
                                  question={deleteQuestion(invoice)}
                                  month={query ? "" : selected}
                                  q={q ?? ""}
                                  action={removeInvoiceAction}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  ))
                )}
              </table>
              <DecoFooter shown={flat.length} total={inScope.length} noun="invoices">
                {query ? (
                  <Link href={`/admin/invoices?month=${selected}`} className="deco-link">
                    Clear search
                  </Link>
                ) : (
                  <>
                    {monthLabel(selected, "long")}: {formatCents(summary.totalCents)} invoiced, balance due{" "}
                    <span className={summary.balanceCents > 0 ? "font-semibold text-danger" : "font-semibold"}>{formatCents(summary.balanceCents)}</span>
                  </>
                )}
              </DecoFooter>
            </DecoSheet>
          </div>
          <div className="deco-side-col flex flex-col gap-4">
            <DecoActions title="Invoice actions">
              <ul>
                <li>
                  <Link href="/admin/invoices?deleted=1">
                    <Trash2 className="size-4 text-slate" aria-hidden />
                    Deleted invoices
                  </Link>
                </li>
              </ul>
            </DecoActions>
            <DecoActions title="List view">
              <div className="flex flex-col gap-3 px-3.5 py-3">
                <ChoiceGroup label="Group by" setting="group" options={LIST_GROUPS} labels={LIST_GROUP_LABELS} chosen={view.group} back={back} />
                <div className="flex flex-col gap-1 border-t border-line pt-2" aria-label="List view">
                  <ViewSwitch setting="reminders" label="Text reminders" on={view.reminders} month={back.month} q={back.q} />
                  <ViewSwitch setting="details" label="Order & due dates" on={view.details} month={back.month} q={back.q} />
                </div>
                {isFiltered(view) ? (
                  <ListChoice setting="reset" value="" back={back}>
                    <span className="text-sm font-semibold text-lime hover:underline">Reset list view</span>
                  </ListChoice>
                ) : null}
              </div>
            </DecoActions>
            <DecoActions title="Orders from email">
              {intake.ready ? (
                <>
                  <p className="text-sm">
                    Reading new mail for {intakeAddress()} under the label &ldquo;{intakeLabel()}&rdquo;. Each order email becomes one unsent draft marked Needs review.
                    {intakeState?.last_run_at ? ` Last checked ${timestamp(intakeState.last_run_at)}: ${intakeState.last_result ?? ""}.` : " Not checked yet."}
                  </p>
                  <form action={checkEmailAction} className="px-3.5 pb-3">
                    <button type="submit" className="deco-button">
                      Check email now
                    </button>
                  </form>
                </>
              ) : (
                <p className="text-sm">Not connected. Still needed: {intake.missing.join("; ")}.</p>
              )}
            </DecoActions>
          </div>
        </div>
      </AdminShell>
    );
  }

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

          <div className="flex justify-end">
            <details className="group relative" open={filters === "open"}>
              <summary
                aria-label="Filters"
                className="relative inline-flex size-10 cursor-pointer list-none items-center justify-center rounded-full bg-charcoal shadow-sm hover:bg-raised [&::-webkit-details-marker]:hidden"
              >
                <SlidersHorizontal className="size-[1.125rem]" aria-hidden />
                {isFiltered(view) ? <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-lime" aria-label="(changed)" /> : null}
              </summary>
              <div className="absolute top-12 right-0 z-10 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-2xl bg-charcoal p-4 shadow-lg" aria-label="Filters">
                <div className="flex items-center justify-between">
                  <p className="text-base font-semibold">Filters</p>
                  <ListChoice setting="reset" value="" back={back}>
                    <span className="text-sm font-semibold text-lime hover:underline">Reset</span>
                  </ListChoice>
                </div>
                <ChoiceGroup label="Status" setting="status" options={STATUS_FILTERS} labels={STATUS_FILTER_LABELS} chosen={view.status} back={back} />
                <ChoiceGroup label="Group by" setting="group" options={LIST_GROUPS} labels={LIST_GROUP_LABELS} chosen={view.group} back={back} />
                <div className="flex flex-col gap-1 border-t border-line pt-3" aria-label="List view">
                  <ViewSwitch setting="reminders" label="Text reminders" on={view.reminders} month={back.month} q={back.q} />
                  <ViewSwitch setting="details" label="Order & due dates" on={view.details} month={back.month} q={back.q} />
                </div>
              </div>
            </details>
          </div>

          {groups.length === 0 ? (
            <p className="rounded-2xl bg-charcoal/80 px-5 py-10 text-center text-slate shadow-sm">
              {query ? `No ${statusWord}invoices match.` : `No ${statusWord}invoices this month.`}
            </p>
          ) : null}
          {groups.map((section) => (
            <section key={section.key} aria-label={groupLabel(section.key, view.group, now)} className="flex flex-col gap-2">
              <h2 className="flex items-baseline justify-between px-2 text-sm">
                <span className="font-semibold">{groupLabel(section.key, view.group, now)}</span>
                <span className="text-slate tabular-nums">
                  {section.invoices.length} {section.invoices.length === 1 ? "invoice" : "invoices"} · {formatCents(section.totalCents)}
                </span>
              </h2>
              <ul className="flex flex-col rounded-2xl bg-charcoal/80 py-1 shadow-sm">
                {section.invoices.map((invoice) => {
                  const status = listStatus(invoice, now);
                  const owed = balanceCents(invoice);
                  const due = view.details ? orderDueLabel(invoice.deadline, now, invoice.status === "void") : null;
                  const payBy = view.details ? paymentDueLabel(invoice, now) : null;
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
                          {view.details ? (
                            <span className="mt-0.5 flex flex-wrap gap-x-2 text-[0.6875rem] text-slate">
                              <span>{orderedLabel(invoice.created_at, now)}</span>
                              {due ? <span className={due.soon ? "font-semibold text-danger" : "font-medium text-foreground"}>{due.text}</span> : <span>No due date</span>}
                              {payBy ? <span>{payBy}</span> : null}
                            </span>
                          ) : null}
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
                      {view.reminders && invoice.status === "open" ? (
                        <Link
                          href={`/admin/invoices/${invoice.id}/remind`}
                          className="hidden h-7 shrink-0 items-center rounded-full border border-line-strong px-3 text-xs font-medium hover:border-lime hover:text-lime sm:inline-flex"
                        >
                          Text reminder
                        </Link>
                      ) : null}
                      <TrashButton
                        id={invoice.id}
                        label={`invoice INV${invoice.number}`}
                        question={deleteQuestion(invoice)}
                        month={query ? "" : selected}
                        q={q ?? ""}
                        action={removeInvoiceAction}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          <p className="text-center">
            <Link href="/admin/invoices?deleted=1" className="inline-flex items-center gap-1.5 text-sm text-slate hover:text-lime hover:underline">
              <Trash2 className="size-4" aria-hidden />
              Deleted invoices
            </Link>
          </p>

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

/** Business Hub's colored squares for each invoice status. */
const DECO_TONES: Record<keyof typeof LIST_STATUS_LABELS, DecoTone> = { draft: "grey", unpaid: "blue", overdue: "red", paid: "green", void: "grey" };

/** A small form that remembers one Filters choice and comes back with the drop-down open. Works without JavaScript. */
function ListChoice({ setting, value, back, pressed, className = "", children }: { setting: "status" | "group" | "reset"; value: string; back: { month: string; q: string }; pressed?: boolean; className?: string; children: ReactNode }) {
  return (
    <form action={setInvoiceListViewAction} className="contents">
      <input type="hidden" name="setting" value={setting} />
      <input type="hidden" name="value" value={value} />
      <input type="hidden" name="month" value={back.month} />
      <input type="hidden" name="q" value={back.q} />
      <button type="submit" aria-pressed={pressed} className={className}>
        {children}
      </button>
    </form>
  );
}

/** A row of choices, one picked, such as Status: All / Paid / Unpaid / Overdue. */
function ChoiceGroup<T extends string>({ label, setting, options, labels, chosen, back }: { label: string; setting: "status" | "group"; options: readonly T[]; labels: Record<T, string>; chosen: T; back: { month: string; q: string } }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-2 text-xs font-semibold tracking-wide text-slate uppercase">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <ListChoice
            key={option}
            setting={setting}
            value={option}
            back={back}
            pressed={option === chosen}
            className={`h-8 rounded-full border px-3.5 text-sm font-medium ${option === chosen ? "border-lime bg-lime text-white" : "border-line-strong hover:border-lime hover:text-lime"}`}
          >
            {labels[option]}
          </ListChoice>
        ))}
      </div>
    </div>
  );
}

/** An on/off switch above the list. It posts, so it works without JavaScript, and is remembered. */
function ViewSwitch({ setting, label, on, month, q }: { setting: "reminders" | "details"; label: string; on: boolean; month: string; q: string }) {
  return (
    <form action={setInvoiceListViewAction}>
      <input type="hidden" name="setting" value={setting} />
      <input type="hidden" name="value" value={on ? "off" : "on"} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="q" value={q} />
      <button
        type="submit"
        role="switch"
        aria-checked={on}
        className="flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-raised"
      >
        <span className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${on ? "justify-end bg-lime" : "justify-start bg-line-strong"}`} aria-hidden>
          <span className="size-4 rounded-full bg-white shadow-sm" />
        </span>
        {label}
      </button>
    </form>
  );
}

/** Invoices deleted from the list, each with Restore. Drafts are not here: deleting a draft is for good. */
async function DeletedInvoices() {
  const rows = await listDeletedInvoices();
  return (
    <AdminShell active="invoices">
      <div className="invoice-fly min-h-dvh">
        <div className="mx-auto flex max-w-[55rem] flex-col gap-5 px-4 pt-6 pb-16 md:px-0">
          <header className="grid grid-cols-[3rem_1fr_3rem] items-center">
            <Link href="/admin/invoices" aria-label="Back to invoices" className="flex size-12 items-center justify-center rounded-full bg-charcoal shadow-sm hover:bg-raised">
              <ArrowLeft className="size-5" aria-hidden />
            </Link>
            <h1 className="text-center text-2xl font-semibold">Deleted invoices</h1>
            <span aria-hidden />
          </header>
          <p className="text-center text-sm text-slate">
            Finalized invoices you deleted. Stripe keeps every one, with any payment. Restore puts one back on the list as it was.
          </p>
          <ul className="flex flex-col rounded-2xl bg-charcoal/80 py-1 shadow-sm" aria-label="Deleted invoices">
            {rows.length === 0 ? (
              <li className="px-5 py-10 text-center text-slate">No deleted invoices.</li>
            ) : (
              rows.map((invoice) => (
                <li key={invoice.id} className="flex items-center gap-3 px-3">
                  <Link href={`/admin/invoices/${invoice.id}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-2.5 hover:bg-raised/60">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{invoice.customer_name ?? invoice.customer_company ?? "No customer"}</span>
                      <span className="block truncate text-[0.6875rem] text-slate">
                        INV{invoice.number} · {invoice.status === "paid" ? "Paid" : "Void"} · deleted {invoice.deleted_at ? timestamp(invoice.deleted_at) : ""}
                      </span>
                    </span>
                    <span className="text-sm font-medium tabular-nums">{formatCents(invoice.total_cents ?? 0)}</span>
                  </Link>
                  <form action={restoreInvoiceAction}>
                    <input type="hidden" name="id" value={invoice.id} />
                    <button type="submit" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong px-3 text-xs font-medium hover:border-lime hover:text-lime">
                      <RotateCcw className="size-3.5" aria-hidden />
                      Restore
                    </button>
                  </form>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </AdminShell>
  );
}

/** What the trash can asks before deleting, saying what happens to this kind of invoice. */
function deleteQuestion(invoice: { number: string; status: string; customer_name: string | null }): string {
  const name = `invoice INV${invoice.number}${invoice.customer_name ? ` for ${invoice.customer_name}` : ""}`;
  switch (invoice.status) {
    case "draft":
      return `Delete draft ${name}? This can't be undone.`;
    case "open":
      return `Delete ${name}? It is not paid yet, so it will be voided in Stripe first and the customer will no longer be able to pay it.`;
    case "paid":
      return `Delete paid ${name} from the list? The payment stays recorded in Stripe, and the invoice can be restored.`;
    default:
      return `Delete voided ${name} from the list? It can be restored.`;
  }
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
