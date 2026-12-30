import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { landing, site } from "@/config/site";
import { requireAdmin } from "@/server/auth";
import { getInvoice } from "@/server/invoice-db";

import { calendarDay, timestamp } from "../../../format";
import { PrintButton } from "./print-button";
import { AdminShell } from "../../../admin-shell";

export const metadata: Metadata = { title: "Order slip" };
export const dynamic = "force-dynamic";

/** "2026-12-10" reads as a date; anything else (the customer's own words) is shown as written. */
const neededBy = (deadline: string | null) => (deadline === null ? null : /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? calendarDay(deadline) : deadline);

/**
 * A printable slip to go in the bag with the order: who it is for, what is in it, and how it leaves the
 * shop. It shows no prices. The site's header and footer are left off the printout.
 */
export default async function OrderSlipPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const invoice = id.success ? await getInvoice(id.data) : null;
  if (invoice === null || invoice.status === "void") notFound();

  const goods = invoice.items.filter((item) => item.kind === "item");
  const pieces = goods.reduce((sum, item) => sum + item.quantity, 0);
  const due = neededBy(invoice.deadline);
  const customer = [invoice.customer_name, invoice.customer_company].filter(Boolean).join(", ");
  const number = invoice.stripe_number ?? invoice.number;

  return (
    <AdminShell active="invoices">
    <div className="mx-auto max-w-3xl px-5 py-10 md:px-8 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link href={`/admin/invoices/${invoice.id}`} className="text-sm font-semibold text-slate hover:text-lime">
          ← Back to invoice {invoice.number}
        </Link>
        <PrintButton />
      </div>

      <article aria-label="Order slip" className="mt-6 rounded-2xl bg-white p-8 text-black print:mt-0 print:rounded-none print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-black/20 pb-5">
          <div>
            <p className="text-2xl font-bold">{site.parent}</p>
            <p className="text-sm">{site.headquarters}</p>
            <p className="text-sm">Text us: {landing.textNumber}</p>
          </div>
          <div className="text-right">
            <p className="text-xl font-bold">Order slip</p>
            <p className="text-sm">Order {number}</p>
            <p className="text-sm">{timestamp(invoice.finalized_at ?? invoice.created_at)}</p>
          </div>
        </header>

        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3 print:grid-cols-3">
          <div>
            <dt className="font-semibold">For</dt>
            <dd className="mt-0.5 text-base">{customer || "No name on file"}</dd>
            {invoice.customer_phone ? <dd>{invoice.customer_phone}</dd> : null}
          </div>
          <div>
            <dt className="font-semibold">{invoice.fulfillment === "shipping" ? "Shipping" : invoice.fulfillment === "pickup" ? "Pickup" : "Pickup or shipping"}</dt>
            <dd className="mt-0.5 text-base">{invoice.fulfillment === null ? "Not set" : invoice.fulfillment === "shipping" ? "Ship to customer" : "Customer picks up"}</dd>
          </div>
          <div>
            <dt className="font-semibold">Needed by</dt>
            <dd className="mt-0.5 text-base">{due ?? "Not given"}</dd>
          </div>
        </dl>

        <table className="mt-6 w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-black/40">
              <th scope="col" className="py-2 pr-4 font-semibold">
                Qty
              </th>
              <th scope="col" className="py-2 pr-4 font-semibold">
                Item
              </th>
              <th scope="col" className="py-2 font-semibold">
                Style
              </th>
            </tr>
          </thead>
          <tbody>
            {goods.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-3">
                  No items on this order yet.
                </td>
              </tr>
            ) : (
              goods.map((item, index) => (
                <tr key={index} className="border-b border-black/15">
                  <td className="py-2.5 pr-4 text-base font-semibold">{item.quantity}</td>
                  <td className="py-2.5 pr-4 text-base">
                    {item.description}
                    {item.shirtColor ? <span className="font-semibold"> · {item.shirtColor}</span> : null}
                  </td>
                  <td className="py-2.5">{item.style ?? ""}</td>
                </tr>
              ))
            )}
          </tbody>
          {goods.length > 1 ? (
            <tfoot>
              <tr>
                <td className="pt-2.5 pr-4 font-semibold">{pieces}</td>
                <td colSpan={2} className="pt-2.5">
                  pieces in total
                </td>
              </tr>
            </tfoot>
          ) : null}
        </table>

        {invoice.decoration ? (
          <p className="mt-5 text-sm">
            <span className="font-semibold">Decoration: </span>
            {invoice.decoration}
          </p>
        ) : null}
        {invoice.notes ? (
          <p className="mt-3 text-sm whitespace-pre-wrap">
            <span className="font-semibold">Notes: </span>
            {invoice.notes}
          </p>
        ) : null}
        <p className="mt-3 text-sm">
          <span className="font-semibold">Payment: </span>
          {invoice.status === "paid" ? "Paid" : "Not paid yet"}
        </p>

        <p className="mt-8 border-t border-black/20 pt-4 text-center text-sm">Thank you for your order. Questions? Text us at {landing.textNumber}.</p>
      </article>
    </div>
    </AdminShell>
  );
}
