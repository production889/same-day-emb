import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import { formatCents, totals } from "@/domain/invoice";
import { requireAdmin } from "@/server/auth";
import { countQuotesByStatus } from "@/server/db";
import { intakeReadiness } from "@/server/email-intake";
import { intakeAddress, intakeLabel } from "@/server/gmail";
import { getIntakeState, listInvoices, toDraft } from "@/server/invoice-db";
import { syncInvoice } from "@/server/invoicing";

import { AdminTabs } from "../admin-tabs";
import { timestamp } from "../format";
import { checkEmailAction, createInvoiceAction } from "./actions";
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

const ROW_GRID = "grid grid-cols-[0.5fr_1.5fr_1.6fr_0.9fr_1.3fr_0.6fr] items-center gap-4 px-6";

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  await requireAdmin();
  const { notice } = await searchParams;
  // Ask Stripe about the most recent unpaid invoices, so Paid shows here without opening each one.
  const before = await listInvoices();
  await Promise.all(before.filter((invoice) => invoice.status === "open").slice(0, 8).map((invoice) => syncInvoice(invoice)));
  const [invoices, counts, intakeState] = await Promise.all([listInvoices(), countQuotesByStatus(), getIntakeState()]);
  const intake = intakeReadiness();

  return (
    <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display-type text-title">Invoices</h1>
          <p className="mt-2 max-w-2xl text-slate">
            Drafts stay here until someone finalizes them. Nothing reaches a customer or Stripe from a draft.
          </p>
          {notice && NOTICES[notice] ? (
            <p role="status" className="mt-3 font-semibold text-lime">
              {NOTICES[notice]}
            </p>
          ) : null}
        </div>
        <form action={createInvoiceAction}>
          <input type="hidden" name="id" value={randomUUID()} />
          <Button type="submit" size="md">
            New invoice
          </Button>
        </form>
      </div>

      <AdminTabs active="invoices" counts={counts} />

      <section aria-labelledby="intake-heading" className="mt-5 rounded-2xl border border-line bg-charcoal p-6">
        <h2 id="intake-heading" className="font-semibold">
          Orders from email
        </h2>
        {intake.ready ? (
          <>
            <p className="mt-1 text-sm text-slate">
              Reading new mail for {intakeAddress()} under the label &ldquo;{intakeLabel()}&rdquo;. Each order email becomes
              one unsent draft marked Needs review.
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

      <div className="mt-5 overflow-x-auto rounded-2xl border border-line bg-charcoal">
        <div className="min-w-[58rem]">
          <div className={`${ROW_GRID} border-b border-line py-3.5 text-xs font-semibold tracking-wider text-slate uppercase`}>
            <span>No.</span>
            <span>Customer</span>
            <span>Lines</span>
            <span>Total</span>
            <span>Status</span>
            <span>Action</span>
          </div>
          {invoices.length === 0 ? (
            <p className="px-6 py-10 text-slate">No invoices yet.</p>
          ) : (
            invoices.map((invoice) => {
              const total = invoice.total_cents ?? totals(toDraft(invoice)).totalCents;
              const goods = invoice.items.filter((item) => item.kind === "item");
              return (
                <div key={invoice.id} className={`${ROW_GRID} border-b border-line py-4 last:border-b-0`}>
                  <p className="font-semibold">{invoice.number}</p>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{invoice.customer_name ?? "No customer yet"}</p>
                    <p className="truncate text-sm text-slate">{invoice.customer_email ?? SOURCE_LABELS[invoice.source]}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {goods.length === 0 ? "No lines yet" : goods.map((item) => `${item.quantity} ${item.description}`).join(", ")}
                    </p>
                    <p className="truncate text-sm text-slate">{SOURCE_LABELS[invoice.source]}</p>
                  </div>
                  <p className="font-semibold">{total === null ? "Price not set" : formatCents(total)}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <span className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold ${INVOICE_BADGE_CLASSES[invoice.status]}`}>
                      {INVOICE_STATUS_LABELS[invoice.status]}
                    </span>
                    {invoice.status === "draft" && invoice.needs_review ? (
                      <span className="inline-flex h-7 items-center rounded-full bg-notice/15 px-3 text-xs font-semibold text-notice">Needs review</span>
                    ) : null}
                    {invoice.status === "open" ? (
                      <Link
                        href={`/admin/invoices/${invoice.id}/remind`}
                        className="inline-flex h-7 items-center rounded-full border border-line-strong px-3 text-xs font-semibold text-foreground hover:border-lime hover:text-lime"
                      >
                        Text reminder
                      </Link>
                    ) : null}
                  </div>
                  <div>
                    <Link href={`/admin/invoices/${invoice.id}`} className={buttonVariants({ size: "md", variant: invoice.status === "draft" ? "default" : "outline" })}>
                      Open
                    </Link>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
