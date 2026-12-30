import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { requireAdmin } from "@/server/auth";
import { getQuote, listQuoteFiles } from "@/server/db";
import { listAttachments } from "@/server/attachments";
import { getInvoice } from "@/server/invoice-db";

import { calendarDay, timestamp } from "../../../format";
import { fileUrl } from "../../../attachments/files-section";
import { PrintButton } from "../slip/print-button";
import { AdminShell } from "../../../admin-shell";

export const metadata: Metadata = { title: "Production slip" };
export const dynamic = "force-dynamic";

/** "2026-12-10" reads as a date; anything else (the customer's own words) is shown as written. */
const neededBy = (deadline: string | null) => (deadline === null ? null : /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? calendarDay(deadline) : deadline);

/**
 * A printable slip for the production team. Its big number is the one in the No. column of the Invoices
 * dashboard, so whoever picks up the job can find the order there. It shows no prices or payment details.
 */
export default async function ProductionSlipPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const invoice = id.success ? await getInvoice(id.data) : null;
  if (invoice === null || invoice.status === "void") notFound();

  const [quote, files] = invoice.quote_id ? await Promise.all([getQuote(invoice.quote_id), listQuoteFiles(invoice.quote_id)]) : [null, []];
  const attached = [...(await listAttachments("invoice", [invoice.id])), ...(invoice.quote_id ? await listAttachments("quote", [invoice.quote_id]) : [])];
  const attachedImages = attached.filter((file) => file.kind === "image");
  const otherFiles = attached.filter((file) => file.kind !== "image");
  const mockup = files.filter((file) => file.kind === "mockup").at(-1) ?? null;
  const goods = invoice.items.filter((item) => item.kind === "item");
  const pieces = goods.reduce((sum, item) => sum + item.quantity, 0);
  const due = neededBy(invoice.deadline);
  const customer = [invoice.customer_name, invoice.customer_company].filter(Boolean).join(", ");

  return (
    <AdminShell active="invoices">
    <div className="mx-auto max-w-3xl px-5 py-10 md:px-8 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link href={`/admin/invoices/${invoice.id}`} className="text-sm font-semibold text-slate hover:text-lime">
          ← Back to invoice {invoice.number}
        </Link>
        <PrintButton label="Print production slip" />
      </div>

      <article aria-label="Production slip" className="mt-6 rounded-2xl bg-white p-8 text-black print:mt-0 print:rounded-none print:p-0">
        <header className="flex flex-wrap items-end justify-between gap-6 border-b-4 border-black pb-5">
          <div>
            <p className="text-sm font-semibold tracking-widest uppercase">Production slip</p>
            <p className="mt-1 text-7xl leading-none font-bold">#{invoice.number}</p>
            <p className="mt-2 text-sm">Find it in Same Day OS under Invoices, No. {invoice.number}.</p>
          </div>
          <div className="text-right text-sm">
            <p>Order made {timestamp(invoice.created_at)}</p>
          </div>
        </header>

        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3 print:grid-cols-3">
          <div>
            <dt className="font-semibold">Customer</dt>
            <dd className="mt-0.5 text-base">{customer || "No name on file"}</dd>
          </div>
          <div>
            <dt className="font-semibold">Needed by</dt>
            <dd className="mt-0.5 text-xl font-bold">{due ?? "Not given"}</dd>
          </div>
          <div>
            <dt className="font-semibold">Leaves by</dt>
            <dd className="mt-0.5 text-base">{invoice.fulfillment === null ? "Not set" : invoice.fulfillment === "shipping" ? "Shipping" : "Customer pickup"}</dd>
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
              <th scope="col" className="py-2 pr-4 font-semibold">
                Style
              </th>
              <th scope="col" className="py-2 font-semibold">
                Done
              </th>
            </tr>
          </thead>
          <tbody>
            {goods.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-3">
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
                  <td className="py-2.5 pr-4">{item.style ?? ""}</td>
                  <td className="py-2.5">
                    <span aria-hidden="true" className="inline-block size-5 border-2 border-black" />
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {goods.length > 1 ? (
            <tfoot>
              <tr>
                <td className="pt-2.5 pr-4 font-semibold">{pieces}</td>
                <td colSpan={3} className="pt-2.5">
                  pieces in total
                </td>
              </tr>
            </tfoot>
          ) : null}
        </table>

        <dl className="mt-5 grid gap-3 text-sm">
          <div>
            <dt className="inline font-semibold">Decoration: </dt>
            <dd className="inline">{invoice.decoration ?? "Not given"}</dd>
          </div>
          {quote?.placement ? (
            <div>
              <dt className="inline font-semibold">Placement: </dt>
              <dd className="inline">{quote.placement}</dd>
            </div>
          ) : null}
          {quote?.garment_color ? (
            <div>
              <dt className="inline font-semibold">Garment color: </dt>
              <dd className="inline">{quote.garment_color}</dd>
            </div>
          ) : null}
          {invoice.notes ? (
            <div className="whitespace-pre-wrap">
              <dt className="inline font-semibold">Notes: </dt>
              <dd className="inline">{invoice.notes}</dd>
            </div>
          ) : null}
        </dl>

        {otherFiles.length ? (
          <p className="mt-4 text-sm">
            <span className="font-semibold">Files in Same Day OS: </span>
            {otherFiles.map((file) => file.file_name).join(", ")}
          </p>
        ) : null}
        {attachedImages.length ? (
          <div className="mt-6 grid grid-cols-2 gap-4 break-inside-avoid">
            {attachedImages.map((file) => (
              <figure key={file.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(file)} alt={file.file_name} className="max-h-72 w-auto max-w-full" />
                <figcaption className="mt-1 text-xs">{file.file_name}</figcaption>
              </figure>
            ))}
          </div>
        ) : null}
        {quote?.artwork_path || mockup ? (
          <figure className="mt-6 break-inside-avoid">
            {/* Served by this site; next/image sets an inline style the CSP blocks. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={quote?.artwork_path ?? `/admin/files/${invoice.quote_id}/${mockup?.file_name}`}
              alt={quote?.artwork_path ? "Artwork for this order" : "Preview the customer saw"}
              className="max-h-80 w-auto max-w-full"
            />
            <figcaption className="mt-2 text-sm">
              {quote?.artwork_path ? "Artwork attached to the quote." : "Preview the customer saw. Approximate, not the final proof."}
            </figcaption>
          </figure>
        ) : null}
      </article>
    </div>
    </AdminShell>
  );
}
