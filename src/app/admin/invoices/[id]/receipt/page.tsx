import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { landing, site } from "@/config/site";
import { formatCents, lineCents, totals } from "@/domain/invoice";
import { requireAdmin } from "@/server/auth";
import { getInvoice, toDraft } from "@/server/invoice-db";
import { syncInvoice } from "@/server/invoicing";

import { timestamp } from "../../../format";
import { PrintButton } from "../slip/print-button";
import { AdminShell } from "../../../admin-shell";

export const metadata: Metadata = { title: "Receipt" };
export const dynamic = "force-dynamic";

/**
 * A printable receipt for a paid invoice, made from this site's own record. Stripe's PDF is made when the
 * invoice is finalized and keeps saying "due" after a payment recorded here, so this is the copy to hand
 * the customer. It only shows prices already on the invoice; it changes nothing.
 */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getInvoice(id.data) : null;
  if (found === null) notFound();
  // Ask Stripe first, so a payment made a minute ago shows here.
  const invoice = await syncInvoice(found);

  const number = invoice.stripe_number ?? invoice.number;
  const sum = totals(toDraft(invoice));
  const total = invoice.total_cents ?? sum.totalCents;
  const paid = invoice.status === "paid";
  const customer = [invoice.customer_name, invoice.customer_company].filter(Boolean).join(", ");
  const method = invoice.paid_note ?? "Paid online through Stripe";

  return (
    <AdminShell active="invoices">
    <div className="mx-auto max-w-3xl px-5 py-10 md:px-8 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link href={`/admin/invoices/${invoice.id}`} className="text-sm font-semibold text-slate hover:text-lime">
          ← Back to invoice {invoice.number}
        </Link>
        {paid ? <PrintButton label="Print receipt" /> : null}
      </div>

      {!paid ? (
        <p className="mt-6 text-slate">This invoice isn&apos;t paid yet, so there is no receipt. Record the payment on the invoice first.</p>
      ) : (
        <article aria-label="Receipt" className="mt-6 rounded-2xl bg-white p-8 text-black print:mt-0 print:rounded-none print:p-0">
          <header className="flex flex-wrap items-start justify-between gap-6 border-b border-black/20 pb-5">
            <div>
              <p className="text-2xl font-bold">{site.parent}</p>
              <p className="text-sm">{site.headquarters}</p>
              <p className="text-sm">Text us: {landing.textNumber}</p>
            </div>
            <div className="text-right">
              <p className="text-xl font-bold">Receipt</p>
              <p className="text-sm">Invoice {number}</p>
              {invoice.paid_at ? <p className="text-sm">Paid {timestamp(invoice.paid_at)}</p> : null}
            </div>
          </header>

          <div className="mt-5 flex flex-wrap items-start justify-between gap-6">
            <div className="text-sm">
              <p className="font-semibold">Billed to</p>
              <p className="mt-0.5 text-base">{customer || "No name on file"}</p>
              {invoice.customer_email ? <p>{invoice.customer_email}</p> : null}
              {invoice.customer_phone ? <p>{invoice.customer_phone}</p> : null}
            </div>
            <p className="rounded-lg border-4 border-black px-4 py-1 text-3xl font-bold tracking-widest">PAID</p>
          </div>

          <table className="mt-6 w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-black/40">
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Item
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-semibold">
                  Qty
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-semibold">
                  Each
                </th>
                <th scope="col" className="py-2 text-right font-semibold">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((item, index) => {
                const line = lineCents(item);
                const discount = item.kind === "discount";
                return (
                  <tr key={index} className="border-b border-black/15">
                    <td className="py-2.5 pr-4">
                      {item.description}
                      {item.style ? ` (${item.style})` : ""}
                    </td>
                    <td className="py-2.5 pr-4 text-right">{item.quantity}</td>
                    <td className="py-2.5 pr-4 text-right">{item.unitCents === null ? "" : formatCents(item.unitCents)}</td>
                    <td className="py-2.5 text-right">{line === null ? "" : `${discount ? "-" : ""}${formatCents(line)}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <dl className="mt-4 ml-auto grid w-full max-w-xs gap-1.5 text-sm">
            {sum.taxCents > 0 ? (
              <>
                <div className="flex justify-between">
                  <dt>Subtotal</dt>
                  <dd>{sum.subtotalCents === null ? "" : formatCents(sum.subtotalCents - sum.discountCents)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Sales tax</dt>
                  <dd>{formatCents(sum.taxCents)}</dd>
                </div>
              </>
            ) : null}
            <div className="flex justify-between border-t border-black/40 pt-1.5 text-base font-bold">
              <dt>Total</dt>
              <dd>{total === null ? "" : formatCents(total)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Amount paid</dt>
              <dd>{formatCents(invoice.amount_paid_cents ?? total ?? 0)}</dd>
            </div>
            <div className="flex justify-between font-semibold">
              <dt>Balance due</dt>
              <dd>{formatCents(0)}</dd>
            </div>
          </dl>

          <p className="mt-5 text-sm">
            <span className="font-semibold">Payment: </span>
            {method}
          </p>

          <p className="mt-8 border-t border-black/20 pt-4 text-center text-sm">Thank you for your order. Questions? Text us at {landing.textNumber}.</p>
        </article>
      )}
    </div>
    </AdminShell>
  );
}
