import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import Link from "next/link";
import { Check, ChevronLeft, Download, MoreVertical, Pencil, Printer, Send, Wallet } from "lucide-react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DECORATION_TYPES,
  EMAIL_KIND_LABELS,
  PAYMENT_METHODS,
  PAYMENT_TERMS,
  PAYMENT_TERMS_LABELS,
  TAX_LABELS,
  canFinalize,
  formatCents,
  lineCents,
  problems,
  totals,
  type InvoiceItem,
} from "@/domain/invoice";
import { SALES_TAX_RATE } from "@/config/pricing";
import { requireAdmin } from "@/server/auth";
import { InvoiceDocumentView } from "@/components/invoice/invoice-document-view";
import { invoiceDocument } from "@/domain/invoice-document";
import { customerInvoiceUrl } from "@/server/site-url";
import { getInvoiceSettings, invoiceLogoUrl } from "@/server/invoice-settings";
import {
  getInvoice,
  invoiceLinkToken,
  listApprovedQuotesForEmail,
  listCustomers,
  listEmailsForInvoice,
  listInvoicePayments,
  pendingPaymentOperation,
  replacementOf,
  revisionDraftOf,
  toDraft,
  type InvoiceRow,
  type PaymentOperation,
} from "@/server/invoice-db";
import { ensureInvoiceLinks, isBillingOn, isStripeTestMode, syncInvoice } from "@/server/invoicing";
import { isStripeConfigured } from "@/server/stripe";
import { listAttachments } from "@/server/attachments";
import { isSsConfigured } from "@/server/ssactivewear";
import { isTwilioConfigured } from "@/server/twilio";

import { money, timestamp } from "../../format";
import { FilesSection } from "../../attachments/files-section";
import {
  deleteInvoiceAction,
  restoreInvoiceAction,
  reviseInvoiceAction,
  finalizeInvoiceAction,
  markReviewedAction,
  recordPaymentAction,
  setAsidePaymentAction,
  saveInvoiceAction,
  saveInvoiceDetailsAction,
  textInvoiceAction,
  sendInvoiceAction,
  voidInvoiceAction,
} from "../actions";
import { INVOICE_BADGE_CLASSES, INVOICE_STATUS_LABELS, SOURCE_LABELS } from "../labels";
import { ClientPicker } from "./client-picker";
import { CopyLink } from "./copy-link";
import { DeadlineField } from "./deadline-field";
import { DeleteDraftButton } from "./delete-draft-button";
import { flyButtonClass, flyCardClass, flyPillClass } from "./fly";
import { LineItems } from "./line-items";
import { ScreenBarRoom } from "./screen-bar-room";
import { SheetViewer } from "./sheet-viewer";
import { AdminShell } from "../../admin-shell";

export const metadata: Metadata = { title: "Invoice" };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  "not-draft": "This invoice is no longer a draft, so it can't be changed.",
  email: "That email address doesn't look right. Check it and save again.",
  "email-taken": "Another customer already has that email address. Pick them from the customer list instead.",
  "bad-state": "That state isn't a US state. Pick it from the list.",
  "bad-zip": "That ZIP code doesn't look right. Use 5 digits, like 92408.",
  item: "One of the amounts or line items isn't right. Each line needs a description, and prices are plain amounts like 12.50.",
  "review-confirm": "Tick the box to confirm you checked this against what the customer wrote.",
  "not-ready": "This draft isn't ready to finalize. See what still needs confirming.",
  busy: "This invoice is already being finalized. Give it a moment, then reload.",
  "stripe-off": "Stripe is not set up on this site, so the invoice can't be finalized.",
  "billing-off": "Billing is switched off on this site, so invoices can be drafted but not finalized. The owner turns it on.",
  "stripe-failed": "Stripe did not accept that. Nothing was sent to the customer. Try again in a minute.",
  "total-mismatch": "Stripe's total did not match this invoice's total, so it was not finalized. Nothing was sent. Try once more. If it happens again, tell whoever looks after the site.",
  "quote-not-approved": "The linked quote is no longer approved and unpaid, so this invoice can't be finalized.",
  "original-paid": "The customer already paid the invoice this revises, so the revision was not finalized and nothing changed. Delete this draft. If the amount was wrong, refund or charge the difference in Stripe.",
  "original-not-void": "Stripe did not void the invoice this revises, so the revision was not finalized and the customer can still pay the original. Try again in a minute.",
  "not-revisable": "Only a finalized invoice that is not paid yet can be edited. A paid or voided invoice stays as it is.",
  "not-deleted": "This invoice is not deleted, so there was nothing to restore.",
  "not-open": "Only a finalized invoice can be emailed, and only an unpaid one can be voided or marked paid.",
  "no-email": "Type the customer's email address, then send.",
  "email-off": "Email isn't set up on this site, so the copy wasn't sent. Use Download PDF instead.",
  "void-confirm": "Tick the box to confirm before voiding.",
  "delete-confirm": "Tick the box to confirm before deleting.",
  "pay-method": "Choose how the customer paid.",
  "pay-confirm": "Tick the box to confirm you have the money before recording the payment.",
  "pay-amount": "Type the amount the customer paid, like 50 or 120.00.",
  "pay-too-much": "That is more than is left to pay. Nothing was recorded. Check the amount, or reload: a payment may have come in.",
  "pay-stripe-failed":
    "Stripe has not confirmed that payment, so nothing is marked paid and the customer was told nothing. It is kept as unfinished: open Payment to try it again (it stays the same payment) or set it aside. The reason is in the site's log.",
  "pay-pending": "Another payment on this invoice isn't finished. Open Payment to finish it or set it aside before recording a new one. Nothing new was recorded.",
  "pay-busy": "That payment is being checked with Stripe right now. Reload the page in a minute.",
  "pay-changed": "That payment was already started with other details. Nothing new was recorded. Open Payment again.",
  "set-aside-confirm": "Tick the box to confirm before setting the payment aside.",
  "pay-again": "The payment form was out of date. Open Payment again and record it once more.",
};

const NOTICES: Record<string, string> = {
  saved: "Draft saved. Nothing has been sent.",
  "from-texts": "Draft made from the text conversation. The invoice hasn't been sent. Check it below.",
  "from-texts-existing": "This conversation already has a draft, so it was opened as it is. To have the conversation read again, delete this draft and use @invoice again.",
  "customer-saved": "Customer details saved. Stripe gets them for invoices made from now on.",
  reviewed: "Marked as reviewed.",
  finalized: "Finalized. The payment link is ready below. Nothing has been emailed yet.",
  sent: "Invoice emailed to the customer.",
  voided: "Invoice voided.",
  "payment-recorded": "Payment recorded. Nothing is left to pay, so Stripe shows this invoice as paid.",
  "payment-set-aside":
    "The unfinished payment was set aside. Nothing was marked paid for it. If Stripe made a payment record for it, that record stays in Stripe, not attached to the invoice.",
  "deposit-recorded": "Payment recorded in Stripe. The rest is still to pay, and the customer's link asks only for that.",
  revising: "Editing a revision. The customer still sees and can pay the original until you finalize this.",
  "revision-discarded": "Revision deleted. This invoice did not change.",
  restored: "Invoice restored to the Invoices list.",
  "details-saved": "Invoice details saved.",
};

const TEXT_NOTICES: Record<string, string> = {
  sent: "Invoice link texted to the customer.",
  off: "Texting isn't set up yet, so no text was sent.",
  "no-phone": "That isn't a mobile number we can text. Check it and try again.",
  "opted-out": "This customer replied STOP to texts, so no text was sent.",
  failed: "The text didn't go through. Try again in a minute.",
};

const cardClass = flyCardClass;
const fieldClass = "h-11 rounded-lg border-line-strong bg-raised px-3.5 text-base text-foreground";
const smallSelectClass = "h-10 w-full rounded-lg border border-line-strong bg-raised px-3 text-sm text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm text-slate";

const invoiceAddress = (invoice: InvoiceRow) => ({
  line1: invoice.customer_address_line1,
  line2: invoice.customer_address_line2,
  city: invoice.customer_city,
  state: invoice.customer_state,
  postalCode: invoice.customer_postal_code,
});
const dollars = (cents: number | null | undefined): string => (cents === null || cents === undefined ? "" : (cents / 100).toFixed(2));
const extra = (items: InvoiceItem[], kind: InvoiceItem["kind"]) => items.find((item) => item.kind === kind)?.unitCents ?? null;

export default async function InvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string; text?: string; files?: string }>;
}) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getInvoice(id.data) : null;
  if (found === null) notFound();
  // Ask Stripe where a finalized invoice stands, so the status here is Stripe's and not a guess.
  const invoice = await ensureInvoiceLinks(await syncInvoice(found));
  const { error, notice, text, files: filesResult } = await searchParams;
  const textingOn = isTwilioConfigured();

  const draft = toDraft(invoice);
  const sum = totals(draft);
  const open = problems(draft);
  const blocking = open.filter((problem) => problem.blocking);
  const isDraft = invoice.status === "draft";
  const fromQuote = invoice.source === "quote";
  const stripeOn = isStripeConfigured() && isBillingOn();
  const [emails, customers, earlierQuotes, invoiceFiles, quoteFiles, customerFiles] = await Promise.all([
    listEmailsForInvoice(invoice.id),
    isDraft ? listCustomers() : Promise.resolve([]),
    (invoice.source === "email" || invoice.source === "text") && invoice.customer_email ? listApprovedQuotesForEmail(invoice.customer_email) : Promise.resolve([]),
    listAttachments("invoice", [invoice.id]),
    invoice.quote_id ? listAttachments("quote", [invoice.quote_id]) : Promise.resolve([]),
    invoice.customer_id ? listAttachments("customer", [invoice.customer_id]) : Promise.resolve([]),
  ]);
  const goods = invoice.items.filter((item) => item.kind === "item");
  // Edit on a finalized, unpaid invoice opens a revision; these link the two.
  const [revisionDraftId, replacement, original] = await Promise.all([
    invoice.status === "open" ? revisionDraftOf(invoice.id) : Promise.resolve(null),
    invoice.status === "void" ? replacementOf(invoice.id) : Promise.resolve(null),
    invoice.revises_id ? getInvoice(invoice.revises_id) : Promise.resolve(null),
  ]);
  const originalNumber = original ? (original.stripe_number ?? original.number) : null;
  // A finished invoice opens on the customer's copy: the invoice as the PDF shows it, and its link.
  const sheet = isDraft ? null : invoiceDocument(invoice);
  const [payments, pendingPayment] = isDraft ? [[], null] : await Promise.all([listInvoicePayments(invoice.id), pendingPaymentOperation(invoice.id)]);
  const linkToken = invoice.status === "open" || invoice.status === "paid" ? await invoiceLinkToken(invoice.id) : null;
  const customerLink = linkToken ? customerInvoiceUrl(linkToken) : null;
  const [settings, nonce] = await Promise.all([getInvoiceSettings(), headers().then((list) => list.get("x-nonce") ?? "")]);

  const pillClass = `${flyPillClass} text-lime hover:bg-raised`;

  return (
    <AdminShell active="invoices">
      <div className="invoice-fly min-h-dvh">
        <div className="flex w-full flex-col gap-4 px-4 py-6 md:px-8">
          <div className="flex items-center justify-between gap-3">
            <Link href="/admin/invoices" aria-label="All invoices" className="flex size-12 items-center justify-center rounded-full bg-charcoal shadow-sm hover:bg-raised">
              <ChevronLeft className="size-6" aria-hidden />
            </Link>
            {sheet ? <p className="text-lg font-medium">{sheet.number}</p> : null}
            <div className="flex flex-wrap justify-end gap-2">
              {isDraft ? (
                <>
                  <a href="#preview" className={pillClass}>
                    Preview
                  </a>
                  <button type="submit" form="invoice-form" className={pillClass}>
                    Save
                  </button>
                  <DeleteDraftButton id={invoice.id} action={deleteInvoiceAction} className={`${flyPillClass} text-danger hover:bg-danger/10`} />
                </>
              ) : (
                <Link href={`/admin/invoices/customize?invoice=${invoice.id}`} className={pillClass}>
                  Customize
                </Link>
              )}
            </div>
          </div>

          {error && ERRORS[error] ? (
            <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 font-semibold text-danger">
              {ERRORS[error]}
            </p>
          ) : null}
          {notice && NOTICES[notice] ? (
            <p role="status" className="rounded-xl bg-lime/10 px-4 py-3 font-semibold text-lime">
              {NOTICES[notice]}
            </p>
          ) : null}
          {text && TEXT_NOTICES[text] ? (
            <p role="status" className={`rounded-xl px-4 py-3 font-semibold ${text === "sent" ? "bg-lime/10 text-lime" : "bg-notice/10 text-notice"}`}>
              {TEXT_NOTICES[text]}
            </p>
          ) : null}
          {invoice.deleted_at ? (
            <form action={restoreInvoiceAction} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger/10 px-4 py-3">
              <p role="status" className="font-semibold text-danger">
                Deleted from the Invoices list {timestamp(invoice.deleted_at)}. Stripe still has it{invoice.status === "paid" ? ", with its payment" : ""}.
              </p>
              <input type="hidden" name="id" value={invoice.id} />
              <button type="submit" className="h-9 rounded-full bg-charcoal px-4 text-sm font-semibold shadow-sm hover:bg-raised">
                Restore
              </button>
            </form>
          ) : null}
          {isDraft && original ? (
            <p role="status" className="rounded-xl bg-notice/10 px-4 py-3 font-semibold text-notice">
              Revising invoice{" "}
              <Link href={`/admin/invoices/${original.id}`} className="underline">
                {originalNumber}
              </Link>
              . Change anything below, then finalize. Finalizing voids {originalNumber} in Stripe and makes this the customer&apos;s invoice, with a
              new Stripe number and pay page; the customer&apos;s link keeps working and opens this one. Until then, {originalNumber} stays as it is and can
              still be paid. Delete this draft to drop the changes.
            </p>
          ) : null}
          {revisionDraftId ? (
            <p role="status" className="rounded-xl bg-notice/10 px-4 py-3 font-semibold text-notice">
              A revision of this invoice is being edited.{" "}
              <Link href={`/admin/invoices/${revisionDraftId}`} className="underline">
                Open the revision
              </Link>
              . This invoice stays payable until the revision is finalized.
            </p>
          ) : null}
          {replacement ? (
            <p role="status" className="rounded-xl bg-raised px-4 py-3 font-semibold">
              Replaced by the revised invoice{" "}
              <Link href={`/admin/invoices/${replacement.id}`} className="text-lime underline">
                {replacement.number}
              </Link>
              . This one is void in Stripe and can no longer be paid.
            </p>
          ) : null}
          {invoice.email_after_finalize_at ? (
            <p role="status" className="rounded-xl bg-notice/10 px-4 py-3 font-semibold text-notice">
              The customer wrote again on {timestamp(invoice.email_after_finalize_at)}, after this invoice was finalized. Read their email below. The
              invoice was not changed.
            </p>
          ) : null}

          {sheet ? (
            <section aria-label="Customer's copy of the invoice" className="-mx-4 md:-mx-8">
              <SheetViewer>
                <InvoiceDocumentView
                  document={sheet}
                  payUrl={invoice.status === "open" ? invoice.stripe_url : null}
                  look={settings.look}
                  logoUrl={invoiceLogoUrl(settings)}
                  nonce={nonce}
                />
              </SheetViewer>
            </section>
          ) : null}

          <form id="invoice-form" action={saveInvoiceAction} className="contents">
            <input type="hidden" name="id" value={invoice.id} />

            {isDraft ? (
              <section id="details-sheet" popover="auto" aria-labelledby="details-sheet-heading" className={popoverClass}>
                <DetailsFields invoice={invoice} heading="details-sheet-heading" note="Saved with the draft." />
                <button type="submit" className={`${flyButtonClass} mt-4 h-10`}>
                  Save draft
                </button>
              </section>
            ) : null}

            {isDraft ? (
              <section aria-labelledby="client-heading" className={flyCardClass}>
                <h2 id="client-heading" className="mb-3 text-slate">
                  Client
                </h2>
                <ClientPicker
                  customers={customers.map((customer) => ({ id: customer.id, name: customer.name, company: customer.company, email: customer.email, phone: customer.phone }))}
                  savedId={invoice.customer_id}
                  typed={{
                    name: invoice.customer_name,
                    company: invoice.customer_company,
                    email: invoice.customer_email,
                    phone: invoice.customer_phone,
                    address: invoiceAddress(invoice),
                  }}
                />
              </section>
            ) : null}

            {/* A finished invoice shows only the invoice itself: its number and status are on the sheet and the bar. */}
            {isDraft ? (
            <section aria-labelledby="invoice-heading" className={flyCardClass}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 id="invoice-heading" className="text-2xl font-medium">
                    {invoice.number}
                  </h1>
                  <span className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold ${INVOICE_BADGE_CLASSES[invoice.status]}`}>
                    {INVOICE_STATUS_LABELS[invoice.status]}
                  </span>
                  {isDraft && invoice.needs_review ? (
                    <span className="inline-flex h-7 items-center rounded-full bg-notice/15 px-3 text-xs font-semibold text-notice">Needs review</span>
                  ) : null}
                </div>
                {invoice.payment_terms ? <span className="rounded-md bg-lime/10 px-3 py-1 text-sm text-lime">{PAYMENT_TERMS_LABELS[invoice.payment_terms]}</span> : null}
              </div>
              {isDraft ? (
                <details className="group mt-3" open={invoice.fulfillment === null || invoice.payment_terms === null}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                    <span className="text-base text-lime">Details</span>
                    <span className="text-sm text-slate">{createdDay(invoice.created_at)}</span>
                  </summary>
                  <button type="button" popoverTarget="details-sheet" className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-lime hover:underline">
                    <Pencil className="size-3.5" aria-hidden />
                    Headline and PO number{invoice.headline || invoice.po_number ? `: ${[invoice.headline, invoice.po_number].filter(Boolean).join(" · ")}` : ""}
                  </button>
                  <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <label className={labelClass}>
                        Pickup or shipping
                        <select name="fulfillment" defaultValue={invoice.fulfillment ?? ""} className={smallSelectClass}>
                          <option value="">Choose</option>
                          <option value="pickup">Pickup</option>
                          <option value="shipping">Shipping</option>
                        </select>
                      </label>
                      <DeadlineField saved={invoice.deadline} />
                      <label className={labelClass}>
                        Payment terms
                        <select name="paymentTerms" defaultValue={invoice.payment_terms ?? ""} className={smallSelectClass}>
                          <option value="">Choose</option>
                          {PAYMENT_TERMS.map((terms) => (
                            <option key={terms} value={terms}>
                              {PAYMENT_TERMS_LABELS[terms]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className={labelClass}>
                        Decoration type
                        <select name="decoration" defaultValue={invoice.decoration ?? ""} className={smallSelectClass}>
                          <option value="">Choose</option>
                          {DECORATION_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {type === "Embroidery" ? "Embroidery (EMB)" : type}
                            </option>
                          ))}
                          {invoice.decoration && !DECORATION_TYPES.some((type) => type === invoice.decoration) ? (
                            <option value={invoice.decoration}>{invoice.decoration}</option>
                          ) : null}
                        </select>
                      </label>
                    </div>
                    <SourceLine invoice={invoice} />
                  </div>
                </details>
              ) : null}
            </section>
            ) : null}

            {isDraft ? (
              <>
                {fromQuote ? (
                  <>
                    <section aria-labelledby="items-heading" className={flyCardClass}>
                      <h2 id="items-heading" className="mb-3 text-slate">
                        Items
                      </h2>
                      <ItemTable items={invoice.items} />
                      <p className="mt-3 text-sm text-slate">Copied from the approved quote. To change the pricing, change it on the quote, not here.</p>
                    </section>
                    <section aria-label="Tax and total" className={flyCardClass}>
                      <div className="flex justify-between gap-4 py-2">
                        <span>Sales tax</span>
                        <span className="text-slate">{TAX_LABELS["in-quote"]}</span>
                      </div>
                      <div className="flex justify-between gap-4 border-t border-line pt-3">
                        <span className="font-medium">Total</span>
                        <span className="text-lg font-semibold">{sum.totalCents === null ? "Not known yet" : formatCents(sum.totalCents)}</span>
                      </div>
                    </section>
                  </>
                ) : (
                  <LineItems
                    ssOn={isSsConfigured()}
                    taxRate={SALES_TAX_RATE}
                    initial={goods.map((item) => ({
                      description: item.description,
                      style: item.style ?? "",
                      size: item.size ?? "",
                      threadColor: item.threadColor ?? "",
                      quantity: String(item.quantity),
                      price: dollars(item.unitCents),
                      fromEmail: item.fromEmail,
                      customerSupplied: item.customerSupplied === true,
                      shirtColor: item.shirtColor ?? "",
                    }))}
                    extras={{
                      setupFee: dollars(extra(invoice.items, "setup")),
                      shipping: dollars(extra(invoice.items, "shipping")),
                      discount: dollars(extra(invoice.items, "discount")),
                      chargeTax: invoice.tax_treatment !== "none",
                    }}
                  />
                )}

                <section className={flyCardClass}>
                  <label className="flex flex-col gap-2">
                    <span className="font-medium">Notes</span>
                    <textarea
                      name="notes"
                      maxLength={500}
                      defaultValue={invoice.notes ?? ""}
                      placeholder="Comments will appear at the bottom of your invoice"
                      className="min-h-36 w-full resize-y bg-transparent text-base outline-none placeholder:text-slate"
                    />
                  </label>
                </section>

                <div className="flex flex-col items-center gap-2">
                  <button type="submit" className={`${flyButtonClass} h-12 max-w-sm`}>
                    Save draft
                  </button>
                  <p className="text-sm text-slate">Saving sends nothing to the customer.</p>
                </div>
              </>
            ) : null}
          </form>

          {emails.length > 0 ? (
            <section aria-labelledby="source-heading" className={cardClass}>
              <h2 id="source-heading" className="text-lg font-semibold">
                Source email{emails.length > 1 ? "s" : ""}
              </h2>
              <p className="mt-1 text-sm text-slate">
                Shown as the customer wrote it. A customer saying they paid does not mark anything paid: only Stripe does.
              </p>
              <ol className="mt-4 flex flex-col gap-4">
                {emails.map((email) => (
                  <li key={email.message_id} className="rounded-xl border border-line p-4">
                    <p className="text-sm font-semibold">
                      {email.from_name ?? "Unknown sender"} <span className="font-normal text-slate">{email.from_email ? `<${email.from_email}>` : ""}</span>
                    </p>
                    <p className="text-sm text-slate">
                      {email.subject ?? "(no subject)"} · {email.received_at ? timestamp(email.received_at) : ""}
                      {email.kind ? ` · read as: ${EMAIL_KIND_LABELS[email.kind]}` : ""}
                    </p>
                    <pre className="mt-3 font-sans text-sm break-words whitespace-pre-wrap">{email.body}</pre>
                    {email.attachments.length > 0 ? (
                      <p className="mt-3 text-sm text-slate">Attachments (open them in the mailbox): {email.attachments.join(", ")}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
              <EarlierQuotes quotes={earlierQuotes} />
            </section>
          ) : null}

          {invoice.text_phone ? (
            <section aria-labelledby="conversation-heading" className={cardClass}>
              <h2 id="conversation-heading" className="text-lg font-semibold">
                Read from a text conversation
              </h2>
              <p className="mt-1 text-sm text-slate">
                Prices are only filled in when someone at the shop wrote them in a text or an internal note. Pictures aren&apos;t read.
              </p>
              <Link href={`/admin/texts?phone=${encodeURIComponent(invoice.text_phone)}`} className={`mt-3 ${buttonVariants({ size: "md", variant: "outline" })}`}>
                Open the conversation
              </Link>
              <EarlierQuotes quotes={earlierQuotes} />
            </section>
          ) : null}

          {isDraft ? (
          <section aria-labelledby="preview-heading" className={`${cardClass} scroll-mt-6`} id="preview">
            <h2 id="preview-heading" className="text-lg font-semibold">
              Preview
            </h2>
            <dl className="mt-4 flex flex-col gap-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-slate">Subtotal</dt>
                <dd className="font-semibold">{sum.subtotalCents === null ? "A price is missing" : formatCents(sum.subtotalCents)}</dd>
              </div>
              {sum.discountCents > 0 ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate">Discount</dt>
                  <dd className="font-semibold">−{formatCents(sum.discountCents)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-4">
                <dt className="text-slate">Sales tax</dt>
                <dd className="text-right font-semibold">
                  {invoice.tax_treatment === null
                    ? "Not chosen"
                    : invoice.tax_treatment === "added"
                      ? formatCents(sum.taxCents)
                      : invoice.tax_treatment === "none"
                        ? "None on this invoice"
                        : "As approved on the quote"}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-t border-line pt-2 text-base">
                <dt className="font-semibold">Total</dt>
                <dd className="font-semibold">
                  {invoice.total_cents !== null ? formatCents(invoice.total_cents) : sum.totalCents === null ? "Not known yet" : formatCents(sum.totalCents)}
                </dd>
              </div>
            </dl>

            {isDraft ? (
              <>
                {open.length > 0 ? (
                  <div className="mt-5">
                    <p className="text-sm font-semibold">{blocking.length > 0 ? "Confirm before finalizing" : "Worth a look"}</p>
                    <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-sm">
                      {open.map((problem) => (
                        <li key={problem.text} className={problem.blocking ? "text-notice" : "text-slate"}>
                          {problem.text}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {invoice.needs_review ? (
                  <form action={markReviewedAction} className="mt-5 rounded-xl border border-line p-4">
                    <input type="hidden" name="id" value={invoice.id} />
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" name="confirm" value="yes" className="mt-1" />
                      <span>I checked this draft against the {invoice.source === "text" ? "conversation" : "email"}, and the customer has placed this order.</span>
                    </label>
                    <Button type="submit" size="md" variant="outline" className="mt-3">
                      Mark reviewed
                    </Button>
                  </form>
                ) : null}
                <form action={finalizeInvoiceAction} className="mt-5">
                  <input type="hidden" name="id" value={invoice.id} />
                  <Button type="submit" size="md" disabled={!canFinalize(draft) || !stripeOn}>
                    {originalNumber ? `Finalize revision and void ${originalNumber}` : "Finalize and get payment link"}
                  </Button>
                  <p className="mt-2 text-sm text-slate">
                    {stripeOn
                      ? "Finalizing makes the invoice in Stripe and gives you its payment link. It can't be edited afterwards. Nothing is emailed until you send it. For a walk-in paying in person, finalize first, then record the payment below."
                      : "Billing is not switched on for this site yet, so invoices can be drafted but not finalized."}
                    {stripeOn && isStripeTestMode() ? " Stripe is in test mode: no real money moves." : ""}
                  </p>
                </form>
              </>
            ) : null}
          </section>
          ) : null}

          {invoice.status === "open" || invoice.status === "paid" ? (
            <section id="send-sheet" popover="auto" aria-labelledby="copy-heading" className={popoverClass}>
              <div className="flex items-center justify-between gap-3">
                <h2 id="copy-heading" className="text-lg font-semibold">
                  Send invoice
                </h2>
                <CloseButton target="send-sheet" />
              </div>
              {customerLink ? (
                <div className="mt-4 flex flex-col gap-2">
                  <p className="text-sm font-semibold">Customer&apos;s link</p>
                  <p className="text-sm text-slate">
                    Opens this invoice with its PDF{invoice.status === "open" ? " and a button to pay" : ""}. Anyone with the link can see it, so send it only to the customer.
                  </p>
                  <p className="rounded-lg bg-raised px-3 py-2 text-sm break-all">{customerLink}</p>
                  <CopyLink url={customerLink} className={`${flyPillClass} h-10 gap-2 self-start text-sm text-lime hover:bg-raised`} />
                </div>
              ) : null}
              {invoice.status === "paid" ? (
                <>
                  <Link href={`/admin/invoices/${invoice.id}/receipt`} className={`${buttonVariants({ size: "md" })} mt-4`}>
                    Print receipt
                  </Link>
                  <p className="mt-2 text-sm text-slate">A receipt marked PAID, with the items, total and how they paid. Print it or save it as a PDF.</p>
                </>
              ) : null}
              {invoice.stripe_pdf_url ? (
                <a
                  href={invoice.stripe_pdf_url}
                  target="_blank"
                  rel="noreferrer"
                  className={`${buttonVariants({ size: "md", variant: "outline" })} mt-4`}
                >
                  Stripe&apos;s invoice PDF
                </a>
              ) : (
                <p className="mt-3 text-sm text-slate">Stripe&apos;s PDF of this invoice isn&apos;t available right now. Reload the page in a minute.</p>
              )}
              <p className="mt-2 text-sm text-slate">
                Opens Stripe&apos;s PDF of the invoice{invoice.stripe_number ? ` (${invoice.stripe_number})` : ""} in a new tab.
                {invoice.status === "paid" && invoice.paid_note ? " Stripe made it before the payment you recorded, so it may still show an amount due. Use Print receipt for the customer." : " Print it from there."}
              </p>
              <form action={sendInvoiceAction} className="mt-5 border-t border-line pt-4">
                <input type="hidden" name="id" value={invoice.id} />
                <label className={labelClass}>
                  Customer&apos;s email
                  <Input name="email" type="email" maxLength={120} defaultValue={invoice.customer_email ?? ""} placeholder="name@example.com" autoComplete="off" className={fieldClass} />
                </label>
                <Button type="submit" size="md" variant={invoice.sent_at ? "outline" : "default"} className="mt-3">
                  {invoice.status === "paid" ? "Email a copy to customer" : invoice.sent_at ? "Email it again" : "Email invoice to customer"}
                </Button>
                <p className="mt-2 text-sm text-slate">
                  {invoice.status === "paid"
                    ? "Sends a copy marked paid, with a link where they can download the invoice and receipt."
                    : "Stripe emails the invoice with a button to pay it."}
                  {invoice.sent_at ? ` Last emailed ${timestamp(invoice.sent_at)}.` : ""} A new address here is saved to the customer.
                </p>
              </form>
              {textingOn ? (
                <form action={textInvoiceAction} className="mt-5 border-t border-line pt-4">
                  <input type="hidden" name="id" value={invoice.id} />
                  <label className={labelClass}>
                    Customer&apos;s mobile
                    <Input name="phone" type="tel" maxLength={30} defaultValue={invoice.customer_phone ?? ""} placeholder="(909) 555-0123" autoComplete="off" className={fieldClass} />
                  </label>
                  <Button type="submit" size="md" variant="outline" className="mt-3">
                    Text the invoice link
                  </Button>
                  <p className="mt-2 text-sm text-slate">
                    {invoice.status === "paid" ? "Texts the link where they can download the invoice and receipt." : "Texts the link where they can view and pay it."} A new number here is saved to the customer.
                  </p>
                </form>
              ) : null}
            </section>
          ) : null}

          {sheet ? (
            <>
              <ScreenBarRoom />
              <div data-screen-bar="" className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-charcoal shadow-[0_-4px_16px_rgba(0,0,0,0.06)] lg:left-60">
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 pt-3 pb-2">
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[0.6875rem] text-slate uppercase">Total</p>
                      <p className="text-xl font-semibold tabular-nums">{formatCents(sheet.totalCents)}</p>
                      {invoice.status === "open" && sheet.paidCents > 0 ? (
                        <p className="text-sm tabular-nums">
                          Paid {formatCents(sheet.paidCents)} · <span className="font-semibold text-danger">{formatCents(sheet.balanceCents)} left</span>
                        </p>
                      ) : null}
                      <p className="text-sm text-lime">{sheet.billTo.name}</p>
                      {invoice.status === "open" || invoice.status === "paid" ? (
                        <button type="button" popoverTarget="paid-sheet" className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong px-4 text-sm font-semibold hover:border-lime hover:text-lime">
                          <Wallet className="size-4" aria-hidden />
                          {invoice.status === "paid" ? "Payments" : "Payment"}
                        </button>
                      ) : null}
                    </div>
                    <div className="text-right">
                      <p className="text-[0.6875rem] text-slate uppercase">Status</p>
                      <span className={`mt-1 inline-flex h-7 items-center rounded-md px-3 text-sm font-semibold ${INVOICE_BADGE_CLASSES[invoice.status]}`}>
                        {invoice.status === "open" ? (invoice.sent_at ? "Sent" : "Not sent") : INVOICE_STATUS_LABELS[invoice.status]}
                      </span>
                    </div>
                  </div>
                  {invoice.status === "open" || invoice.status === "paid" ? (
                    <button type="button" popoverTarget="send-sheet" className={`${flyButtonClass} h-11`}>
                      <Send className="size-5" aria-hidden />
                      Send invoice
                    </button>
                  ) : null}
                  <div className="grid grid-cols-3 divide-x divide-line text-sm">
                    {invoice.status === "open" ? (
                      revisionDraftId ? (
                        <Link href={`/admin/invoices/${revisionDraftId}`} className="flex h-10 items-center justify-center gap-1.5 hover:bg-raised">
                          <Pencil className="size-4" aria-hidden />
                          Edit
                        </Link>
                      ) : (
                        <form action={reviseInvoiceAction} className="contents">
                          <input type="hidden" name="id" value={invoice.id} />
                          <button type="submit" className="flex h-10 items-center justify-center gap-1.5 hover:bg-raised">
                            <Pencil className="size-4" aria-hidden />
                            Edit
                          </button>
                        </form>
                      )
                    ) : invoice.status === "paid" ? (
                      <button type="button" popoverTarget="details-sheet" className="flex h-10 items-center justify-center gap-1.5 hover:bg-raised">
                        <Pencil className="size-4" aria-hidden />
                        Edit
                      </button>
                    ) : (
                      <span className="flex h-10 items-center justify-center gap-1.5 text-slate">Void</span>
                    )}
                    {invoice.status === "open" ? (
                      <button type="button" popoverTarget="paid-sheet" className="flex h-10 items-center justify-center gap-2 hover:bg-raised">
                        <span className="h-4 w-7 rounded-full bg-line-strong p-0.5" aria-hidden>
                          <span className="block size-3 rounded-full bg-white" />
                        </span>
                        {sheet.paidCents > 0 ? "Part paid" : "Unpaid"}
                      </button>
                    ) : (
                      <span className="flex h-10 items-center justify-center gap-1.5 text-slate">
                        {invoice.status === "paid" ? <Check className="size-4 text-emerald-700" aria-hidden /> : null}
                        {INVOICE_STATUS_LABELS[invoice.status]}
                      </span>
                    )}
                    <button type="button" popoverTarget="more-menu" className="flex h-10 items-center justify-center gap-1.5 hover:bg-raised">
                      <MoreVertical className="size-4" aria-hidden />
                      More
                    </button>
                  </div>
                </div>
              </div>

              <div id="more-menu" popover="auto" className={menuClass}>
                <a href={`/admin/invoices/${invoice.id}/pdf`} download className={menuItemClass}>
                  <Download className="size-4" aria-hidden />
                  Download PDF
                </a>
                <a href={`/admin/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer" className={menuItemClass}>
                  <Printer className="size-4" aria-hidden />
                  Print
                </a>
                {customerLink ? <CopyLink url={customerLink} className={menuItemClass} /> : null}
                {invoice.quote_id ? (
                  <Link href={`/admin/quotes/${invoice.quote_id}`} className={menuItemClass}>
                    Open the quote
                  </Link>
                ) : null}
                {invoice.customer_id ? (
                  <Link href={`/admin/customers/${invoice.customer_id}?invoice=${invoice.id}`} className={menuItemClass}>
                    Edit customer and billing address
                  </Link>
                ) : null}
                {invoice.status !== "void" ? (
                  <>
                    <Link href={`/admin/invoices/${invoice.id}/slip`} className={menuItemClass}>
                      Order slip
                    </Link>
                    <Link href={`/admin/invoices/${invoice.id}/production`} className={menuItemClass}>
                      Production slip
                    </Link>
                  </>
                ) : null}
                {invoice.status === "paid" ? (
                  <Link href={`/admin/invoices/${invoice.id}/receipt`} className={menuItemClass}>
                    Print receipt
                  </Link>
                ) : null}
                {invoice.stripe_pdf_url ? (
                  <a href={invoice.stripe_pdf_url} target="_blank" rel="noreferrer" className={menuItemClass}>
                    Stripe&apos;s invoice PDF
                  </a>
                ) : null}
                {invoice.status === "open" ? (
                  <button type="button" popoverTarget="void-sheet" className={`${menuItemClass} text-danger`}>
                    Void invoice
                  </button>
                ) : null}
              </div>

              {invoice.status === "open" || invoice.status === "paid" ? (
                <PaymentSheet
                  invoice={invoice}
                  totalCents={sheet.totalCents}
                  paidCents={sheet.paidCents}
                  leftCents={sheet.balanceCents}
                  payments={payments}
                  pending={pendingPayment}
                />
              ) : null}

              {invoice.status === "paid" ? (
                <section id="details-sheet" popover="auto" aria-labelledby="details-sheet-heading" className={popoverClass}>
                  <DetailsForm invoice={invoice} heading="details-sheet-heading" />
                </section>
              ) : null}

              {invoice.status === "open" ? (
                <>
                  <section id="void-sheet" popover="auto" aria-labelledby="void-sheet-heading" className={popoverClass}>
                    <div className="flex items-center justify-between gap-3">
                      <h2 id="void-sheet-heading" className="text-lg font-semibold">
                        Void invoice
                      </h2>
                      <CloseButton target="void-sheet" />
                    </div>
                    <p className="mt-1 text-sm text-slate">Only Stripe cancels a finished invoice, so it is voided there, not deleted.</p>
                  <form action={voidInvoiceAction} className="mt-4">
                    <input type="hidden" name="id" value={invoice.id} />
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" name="confirm" value="yes" className="mt-1" />
                      <span>Void this invoice. The customer will no longer be able to pay it.</span>
                    </label>
                    <Button type="submit" size="md" variant="destructive" className="mt-3">
                      Void invoice
                    </Button>
                  </form>
                  </section>
                </>
              ) : null}
            </>
          ) : null}

          <FilesSection
            ownerType="invoice"
            ownerId={invoice.id}
            files={invoiceFiles}
            result={filesResult}
            inherited={[
              ...(invoice.quote_id ? [{ label: "quote", href: `/admin/quotes/${invoice.quote_id}#files`, files: quoteFiles }] : []),
              ...(invoice.customer_id ? [{ label: "customer", href: `/admin/customers/${invoice.customer_id}#files`, files: customerFiles }] : []),
            ]}
          />
          {/* Room at the foot of the page for the bar fixed at the bottom, at its real height, so the last card clears it. */}
          {sheet ? <div className="h-[calc(var(--screen-bar-h,10rem)+1rem)] shrink-0 print:hidden" aria-hidden /> : null}
        </div>
      </div>
    </AdminShell>
  );
}

const popoverClass =
  "fixed inset-x-0 top-auto bottom-0 m-0 mx-auto max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-charcoal p-5 text-foreground shadow-2xl backdrop:bg-black/40 sm:bottom-auto sm:top-[10dvh] sm:rounded-2xl";
const menuClass =
  "fixed inset-x-0 top-auto bottom-28 m-0 mx-auto w-[min(22rem,calc(100%-2rem))] rounded-xl bg-charcoal py-1.5 text-foreground shadow-2xl backdrop:bg-black/30";
const menuItemClass = "flex h-11 w-full items-center gap-3 px-4 text-left text-sm hover:bg-raised";

function CloseButton({ target }: { target: string }) {
  return (
    <button type="button" popoverTarget={target} popoverTargetAction="hide" className="h-9 rounded-full px-3 text-sm font-semibold text-slate hover:bg-raised">
      Close
    </button>
  );
}

/** Invoice Fly's Invoice Details: number and dates for reference, and the headline and PO number to edit. */
function DetailsFields({ invoice, heading, note, form }: { invoice: InvoiceRow; heading: string; note: string; form?: string }) {
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 id={heading} className="text-lg font-semibold">
          Invoice details
        </h2>
        <CloseButton target="details-sheet" />
      </div>
      <dl className="mt-4 flex flex-col divide-y divide-line text-sm">
        <div className="flex justify-between gap-3 py-2">
          <dt className="text-slate">Invoice number</dt>
          <dd className="font-semibold">{invoice.stripe_number ?? invoice.number}</dd>
        </div>
        <div className="flex justify-between gap-3 py-2">
          <dt className="text-slate">Creation date</dt>
          <dd className="text-lime">{createdDay(invoice.created_at)}</dd>
        </div>
      </dl>
      <div className="mt-3 flex flex-col gap-3">
        <label className={labelClass}>
          Custom headline
          <Input name="headline" form={form} maxLength={120} defaultValue={invoice.headline ?? ""} placeholder="Like the job name or event" autoComplete="off" className={fieldClass} />
        </label>
        <label className={labelClass}>
          PO number
          <Input name="poNumber" form={form} maxLength={40} defaultValue={invoice.po_number ?? ""} autoComplete="off" className={fieldClass} />
        </label>
      </div>
      <p className="mt-2 text-sm text-slate">{note}</p>
    </>
  );
}

function DetailsForm({ invoice, heading }: { invoice: InvoiceRow; heading: string }) {
  return (
    <form action={saveInvoiceDetailsAction}>
      <input type="hidden" name="id" value={invoice.id} />
      <DetailsFields
        invoice={invoice}
        heading={heading}
        note="This invoice is paid, so Stripe keeps its items and amounts as they are. The headline and PO number are printed on our copy only and can still change. To correct an amount, refund or charge the difference in Stripe."
      />
      <button type="submit" className={`${flyButtonClass} mt-4 h-10`}>
        Save details
      </button>
    </form>
  );
}

/** Where the invoice came from, with a link to its quote. */
function SourceLine({ invoice }: { invoice: InvoiceRow }) {
  return (
    <p className="text-sm text-slate">
      {SOURCE_LABELS[invoice.source]}
      {invoice.email_kind ? ` · read as: ${EMAIL_KIND_LABELS[invoice.email_kind]}` : ""}
      {invoice.quote_id ? (
        <>
          {" · "}
          <Link href={`/admin/quotes/${invoice.quote_id}`} className="font-semibold text-lime hover:underline">
            Open the quote
          </Link>
        </>
      ) : null}
    </p>
  );
}

/** The day the invoice was started, as "12/28/2026", in the shop's time zone. */
function createdDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { month: "2-digit", day: "2-digit", year: "numeric", timeZone: "America/Los_Angeles" }).format(date);
}


function ItemTable({ items }: { items: InvoiceItem[] }) {
  return (
    <ul className="flex flex-col divide-y divide-line rounded-xl border border-line text-sm">
      {items.map((item, index) => {
        const line = lineCents(item);
        return (
          <li key={index} className="flex justify-between gap-4 px-4 py-3">
            <span>
              {item.kind === "item" ? `${item.quantity} × ` : ""}
              {item.description}
              {item.style ? ` (${item.style})` : ""}
              {item.size ? <span className="text-slate"> · size {item.size}</span> : null}
              {item.threadColor ? <span className="text-slate"> · {item.threadColor} thread</span> : null}
              {item.customerSupplied ? <span className="text-slate"> · customer supplied</span> : null}
              {item.kind === "item" && item.unitCents !== null ? <span className="text-slate"> at {formatCents(item.unitCents)} each</span> : null}
            </span>
            <span className="font-semibold">{line === null ? "Not set" : `${item.kind === "discount" ? "−" : ""}${formatCents(line)}`}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** The customer's approved quotes, for staff to compare a draft with. */
function EarlierQuotes({ quotes }: { quotes: Awaited<ReturnType<typeof listApprovedQuotesForEmail>> }) {
  if (quotes.length === 0) return null;
  return (
    <div className="mt-4 rounded-xl border border-line p-4">
      <p className="text-sm font-semibold">Approved quotes for this email address</p>
      <p className="mt-1 text-sm text-slate">For reference. A price only goes on this invoice when you type it in.</p>
      <ul className="mt-2 flex flex-col gap-1 text-sm">
        {quotes.map((quote) => (
          <li key={quote.id}>
            <Link href={`/admin/quotes/${quote.id}`} className="font-semibold text-lime hover:underline">
              {[quote.quantity, quote.garment_color, quote.product].filter(Boolean).join(" ") || "Quote"}
            </Link>{" "}
            <span className="text-slate">
              {money(quote.final_per_piece)} each, {money(quote.final_total)} total, {timestamp(quote.created_at)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The Payment sheet under the total: what was paid and what is left, each payment staff recorded, and a
 * form to record another, the whole balance or a deposit. Stripe records it; nothing is charged.
 */
function PaymentSheet({
  invoice,
  totalCents,
  paidCents,
  leftCents,
  payments,
  pending,
}: {
  pending: PaymentOperation | null;
  invoice: InvoiceRow;
  totalCents: number;
  paidCents: number;
  leftCents: number;
  payments: Array<{ id: string; created_at: string; amount_cents: number; method: string; note: string | null }>;
}) {
  return (
    <section id="paid-sheet" popover="auto" aria-labelledby="paid-sheet-heading" className={popoverClass}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="paid-sheet-heading" className="text-lg font-semibold">
          Payment
        </h2>
        <CloseButton target="paid-sheet" />
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-raised/60 p-3 text-center text-sm">
        <div>
          <dt className="text-slate">Total</dt>
          <dd className="font-semibold tabular-nums">{formatCents(totalCents)}</dd>
        </div>
        <div>
          <dt className="text-slate">Paid</dt>
          <dd className="font-semibold tabular-nums">{formatCents(paidCents)}</dd>
        </div>
        <div>
          <dt className="text-slate">Left to pay</dt>
          <dd className={`font-semibold tabular-nums ${leftCents > 0 ? "text-danger" : ""}`}>{formatCents(leftCents)}</dd>
        </div>
      </dl>
      {payments.length > 0 ? (
        <ul aria-label="Payments recorded" className="mt-3 flex flex-col divide-y divide-line text-sm">
          {payments.map((payment) => (
            <li key={payment.id} className="flex items-baseline justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="font-semibold">{payment.method}</span>
                {payment.note ? <span className="text-slate"> · {payment.note}</span> : null}
                <span className="block text-xs text-slate">{timestamp(payment.created_at)}</span>
              </span>
              <span className="font-semibold tabular-nums">{formatCents(payment.amount_cents)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {pending ? (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-notice/60 bg-notice/10 p-3 text-sm" role="status">
          <p className="font-semibold">Not finished: {formatCents(pending.amount_cents)} {pending.method}{pending.note ? ` · ${pending.note}` : ""}</p>
          <p className="text-slate">
            Started {timestamp(pending.created_at)}. The site couldn&apos;t confirm this payment with Stripe. Stripe may already count it in
            Paid above; it isn&apos;t in the list of payments yet.{" "}
            {pending.busy ? "It is being checked with Stripe right now: reload in a minute." : "Finish it, or set it aside, before recording another payment."}
          </p>
          <form action={recordPaymentAction} className="flex flex-col gap-2">
            <input type="hidden" name="id" value={invoice.id} />
            <input type="hidden" name="paymentKey" value={pending.key} />
            <input type="hidden" name="amount" value={(pending.amount_cents / 100).toFixed(2)} />
            <input type="hidden" name="method" value={pending.method} />
            <input type="hidden" name="note" value={pending.note ?? ""} />
            <input type="hidden" name="confirm" value="yes" />
            <Button type="submit" size="md" className="self-start">
              Finish recording
            </Button>
            <span className="text-xs text-slate">Checks with Stripe first. It stays this one payment: Stripe never gets it twice.</span>
          </form>
          <form action={setAsidePaymentAction} className="flex flex-col gap-2 border-t border-line pt-2">
            <input type="hidden" name="id" value={invoice.id} />
            <input type="hidden" name="paymentKey" value={pending.key} />
            <label className="flex items-start gap-2">
              <input type="checkbox" name="confirm" value="yes" className="mt-1" />
              <span>The customer didn&apos;t pay this, or it was entered wrong. If Stripe has it after all, it is finished instead.</span>
            </label>
            <button type="submit" className="self-start text-sm font-semibold text-danger hover:underline">
              Set it aside
            </button>
          </form>
        </div>
      ) : invoice.status === "open" && leftCents > 0 ? (
        <form action={recordPaymentAction} className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
          <input type="hidden" name="id" value={invoice.id} />
          {/* Made once per showing of the form, so a second click records the payment once. */}
          <input type="hidden" name="paymentKey" value={randomUUID()} />
          <p className="text-sm font-semibold">Record a payment</p>
          <label className={labelClass}>
            Amount paid
            <Input name="amount" inputMode="decimal" required defaultValue={(leftCents / 100).toFixed(2)} autoComplete="off" className={`${fieldClass} tabular-nums`} />
            <span className="text-xs">The whole {formatCents(leftCents)} left, or less for a deposit.</span>
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm text-slate">How they paid</legend>
            <div className="flex flex-wrap gap-2">
              {PAYMENT_METHODS.map((method) => (
                <label
                  key={method}
                  className="cursor-pointer rounded-full border border-line-strong px-3.5 py-1.5 text-sm font-semibold has-[:checked]:border-lime has-[:checked]:bg-lime/15 has-[:checked]:text-lime has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lime"
                >
                  <input type="radio" name="method" value={method} required className="sr-only" />
                  {method}
                </label>
              ))}
            </div>
          </fieldset>
          <label className={labelClass}>
            Note (optional)
            <Input name="note" maxLength={120} placeholder="Zelle confirmation, check number, who took it" autoComplete="off" className={fieldClass} />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="confirm" value="yes" className="mt-1" />
            <span>We have this money.</span>
          </label>
          <Button type="submit" size="md" className="self-start">
            Record payment
          </Button>
          <p className="text-xs text-slate">
            Stripe records it as paid outside Stripe and charges nothing. A deposit lowers what the customer&apos;s link asks for; the invoice turns Paid when nothing is left.
          </p>
        </form>
      ) : invoice.status === "paid" ? (
        <p className="mt-3 text-sm text-slate">Paid in full{invoice.paid_note ? `: ${invoice.paid_note}` : ""}.</p>
      ) : null}
    </section>
  );
}
