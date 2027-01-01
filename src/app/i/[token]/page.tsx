import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";

import { InvoiceDocumentView } from "@/components/invoice/invoice-document-view";
import { formatCents } from "@/domain/invoice";
import { invoiceDocument } from "@/domain/invoice-document";
import { getInvoiceByToken } from "@/server/invoice-db";
import { getInvoiceSettings, invoiceLogoUrl } from "@/server/invoice-settings";
import { syncInvoice } from "@/server/invoicing";
import { flyButtonClass } from "@/app/admin/invoices/[id]/fly";

export const metadata: Metadata = { title: "Your invoice", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/** The customer's copy of a finished invoice. Anyone with the link can open it, so the link token is long and random. */
export default async function CustomerInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = TOKEN_PATTERN.test(token) ? await getInvoiceByToken(token) : null;
  if (found === null) notFound();
  // Ask Stripe first, so a payment made a minute ago shows as paid.
  const invoice = await syncInvoice(found);
  const document = invoiceDocument(invoice);
  const payUrl = invoice.status === "open" ? invoice.stripe_url : null;
  const [settings, nonce] = await Promise.all([getInvoiceSettings(), headers().then((list) => list.get("x-nonce") ?? "")]);

  return (
    <div className="invoice-fly min-h-dvh">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 md:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold">Invoice {document.number}</h1>
          <a
            href={`/i/${token}/pdf`}
            download
            className="inline-flex h-10 items-center gap-2 rounded-full bg-charcoal px-5 text-sm font-semibold text-lime shadow-sm hover:bg-raised"
          >
            <Download className="size-4" aria-hidden />
            Download PDF
          </a>
        </div>

        <InvoiceDocumentView document={document} payUrl={payUrl} look={settings.look} logoUrl={invoiceLogoUrl(settings)} nonce={nonce} />

        {payUrl ? (
          <a href={payUrl} className={`${flyButtonClass} h-12`}>
            Pay {formatCents(document.balanceCents)}
          </a>
        ) : null}
      </div>
    </div>
  );
}
