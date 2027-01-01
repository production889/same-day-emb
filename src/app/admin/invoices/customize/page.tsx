import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { invoiceDocument, type InvoiceDocument } from "@/domain/invoice-document";
import { requireAdmin } from "@/server/auth";
import { getInvoice } from "@/server/invoice-db";
import { getInvoiceSettings, invoiceLogoUrl } from "@/server/invoice-settings";

import { AdminShell } from "../../admin-shell";
import { CustomizeStudio, type Tab } from "./studio";

export const metadata: Metadata = { title: "Customize invoices" };
export const dynamic = "force-dynamic";

const RESULTS: Record<string, { text: string; good: boolean }> = {
  saved: { text: "Saved. Every invoice now looks like this, the ones already sent included.", good: true },
  "logo-saved": { text: "Logo saved.", good: true },
  "logo-removed": { text: "Logo removed. Invoices show the Same Day Embroidery logo instead.", good: true },
  "logo-missing": { text: "Pick a picture file for the logo.", good: false },
  "logo-big": { text: "That picture is over 1 MB. Save a smaller copy and try again.", good: false },
  "logo-type": { text: "The logo has to be a PNG or JPEG picture.", good: false },
};

/** Shown when the screen isn't opened from an invoice: an example, clearly marked, with no real customer. */
const EXAMPLE: InvoiceDocument = {
  number: "EXAMPLE",
  date: "",
  due: "On receipt",
  status: "open",
  billTo: { name: "Example customer", lines: [] },
  rows: [{ title: "Example item", details: [], quantity: 1, unitCents: 0, amountCents: 0 }],
  pieces: 1,
  subtotalCents: 0,
  discountCents: 0,
  taxCents: 0,
  totalCents: 0,
  paidCents: 0,
  balanceCents: 0,
  terms: null,
  notes: null,
  headline: null,
  poNumber: null,
};

export default async function CustomizePage({ searchParams }: { searchParams: Promise<{ invoice?: string; tab?: string; result?: string }> }) {
  await requireAdmin();
  const { invoice: invoiceParam, tab: tabParam, result } = await searchParams;
  const invoiceId = z.uuid().safeParse(invoiceParam);
  const invoice = invoiceId.success ? await getInvoice(invoiceId.data) : null;
  const settings = await getInvoiceSettings();
  const tab = z.enum(["logo", "color", "info"]).catch("logo").parse(tabParam) satisfies Tab;
  const message = result ? RESULTS[result] : undefined;
  const backHref = invoice ? `/admin/invoices/${invoice.id}` : "/admin/invoices";

  return (
    <AdminShell active="invoices">
      <div className="invoice-fly min-h-dvh">
        <header className="flex h-16 items-center justify-between gap-3 border-b border-line bg-charcoal px-4">
          <Link href={backHref} aria-label={invoice ? `Back to ${invoice.number}` : "All invoices"} className="flex size-10 items-center justify-center rounded-full hover:bg-raised">
            <ArrowLeft className="size-5" aria-hidden />
          </Link>
          <h1 className="text-lg font-medium">Customize</h1>
          <span className="size-10" />
        </header>
        {message ? (
          <p role={message.good ? "status" : "alert"} className={`px-4 py-2 text-center text-sm font-semibold ${message.good ? "bg-lime/10 text-lime" : "bg-danger/10 text-danger"}`}>
            {message.text}
          </p>
        ) : null}
        <CustomizeStudio
          // A new key after each save, so the screen starts from what was saved.
          key={settings.version}
          document={invoice ? invoiceDocument(invoice) : EXAMPLE}
          initial={settings.look}
          logoUrl={invoiceLogoUrl(settings)}
          invoiceId={invoice?.id ?? null}
          tab={tab}
        />
      </div>
    </AdminShell>
  );
}
