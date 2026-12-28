import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DUE_DAY_OPTIONS,
  EMAIL_KIND_LABELS,
  TAX_LABELS,
  formatCents,
  lineCents,
  problems,
  totals,
  type InvoiceItem,
} from "@/domain/invoice";
import { requireAdmin } from "@/server/auth";
import { getInvoice, listApprovedQuotesForEmail, listCustomers, listEmailsForInvoice, toDraft, type InvoiceRow } from "@/server/invoice-db";
import { PAID_OUTSIDE_METHODS, ensureInvoiceLinks, isBillingOn, isStripeTestMode, syncInvoice } from "@/server/invoicing";
import { isStripeConfigured } from "@/server/stripe";
import { isWebhookConfigured } from "@/server/stripe-invoices";
import { listAttachments } from "@/server/attachments";
import { isSsConfigured } from "@/server/ssactivewear";
import { isTwilioConfigured } from "@/server/twilio";

import { calendarDay, money, timestamp } from "../../format";
import { AddressFields } from "../../address-fields";
import { FilesSection } from "../../attachments/files-section";
import { addressLines } from "@/domain/address";
import {
  deleteInvoiceAction,
  finalizeInvoiceAction,
  markReviewedAction,
  recordPaymentAction,
  saveInvoiceAction,
  textInvoiceAction,
  sendInvoiceAction,
  voidInvoiceAction,
} from "../actions";
import { INVOICE_BADGE_CLASSES, INVOICE_STATUS_LABELS, SOURCE_LABELS } from "../labels";
import { DeadlineField } from "./deadline-field";
import { LineItems } from "./line-items";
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
  "due-days": "Choose when payment is due, then finalize.",
  busy: "This invoice is already being finalized. Give it a moment, then reload.",
  "stripe-off": "Stripe is not set up on this site, so the invoice can't be finalized.",
  "billing-off": "Billing is switched off on this site, so invoices can be drafted but not finalized. The owner turns it on.",
  "stripe-failed": "Stripe did not accept that. Nothing was sent to the customer. Try again in a minute.",
  "total-mismatch": "Stripe's total did not match this invoice's total, so it was not finalized. Nothing was sent. Try once more. If it happens again, tell whoever looks after the site.",
  "quote-not-approved": "The linked quote is no longer approved and unpaid, so this invoice can't be finalized.",
  "not-open": "Only a finalized invoice can be emailed, and only an unpaid one can be voided or marked paid.",
  "no-email": "Type the customer's email address, then send.",
  "email-off": "Email isn't set up on this site, so the copy wasn't sent. Use Print or download PDF instead.",
  "void-confirm": "Tick the box to confirm before voiding.",
  "delete-confirm": "Tick the box to confirm before deleting.",
  "pay-method": "Choose how the customer paid.",
  "pay-confirm": "Tick the box to confirm you have the money before recording the payment.",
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
  "payment-recorded": "Payment recorded. Stripe now shows this invoice as paid outside Stripe.",
};

const TEXT_NOTICES: Record<string, string> = {
  sent: "Invoice link texted to the customer.",
  off: "Texting isn't set up yet, so no text was sent.",
  "no-phone": "That isn't a mobile number we can text. Check it and try again.",
  "opted-out": "This customer replied STOP to texts, so no text was sent.",
  failed: "The text didn't go through. Try again in a minute.",
};

const cardClass = "rounded-2xl border border-line bg-charcoal p-6";
const fieldClass = "h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const selectClass = "h-11 w-full rounded-lg border border-line-strong bg-raised/60 px-3 text-base text-foreground";
const areaClass = "min-h-20 w-full rounded-lg border border-line-strong bg-raised/60 px-3.5 py-2.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm text-slate";
const BLANK_ROWS = 3;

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
  // The payment term is asked on the Finalize form itself, so it is not listed as something to confirm.
  const open = problems(draft, { dueDaysAtFinalize: true });
  const blocking = open.filter((problem) => problem.blocking);
  const readyToFinalize = invoice.status === "draft" && blocking.length === 0;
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
  const rows: Array<InvoiceItem | null> = isDraft && !fromQuote ? [...goods, ...Array.from({ length: BLANK_ROWS }, () => null)] : goods;

  return (
    <AdminShell active="invoices">
    <div className="w-full px-5 py-12 md:px-8 xl:px-10">
      <Link href="/admin/invoices" className="text-sm font-semibold text-slate hover:text-lime">
        ← All invoices
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="display-type text-title">Invoice {invoice.number}</h1>
        <span className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold ${INVOICE_BADGE_CLASSES[invoice.status]}`}>
          {INVOICE_STATUS_LABELS[invoice.status]}
        </span>
        {isDraft && invoice.needs_review ? (
          <span className="inline-flex h-7 items-center rounded-full bg-notice/15 px-3 text-xs font-semibold text-notice">Needs review</span>
        ) : null}
      </div>
      {invoice.status !== "void" ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href={`/admin/invoices/${invoice.id}/slip`} className={buttonVariants({ size: "md", variant: "outline" })}>
            Order slip
          </Link>
          <Link href={`/admin/invoices/${invoice.id}/production`} className={buttonVariants({ size: "md", variant: "outline" })}>
            Production slip
          </Link>
        </div>
      ) : null}
      <p className="mt-2 text-slate">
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
      {error && ERRORS[error] ? (
        <p role="alert" className="mt-4 font-semibold text-danger">
          {ERRORS[error]}
        </p>
      ) : null}
      {notice && NOTICES[notice] ? (
        <p role="status" className="mt-4 font-semibold text-lime">
          {NOTICES[notice]}
        </p>
      ) : null}
      {text && TEXT_NOTICES[text] ? (
        <p role="status" className={`mt-4 font-semibold ${text === "sent" ? "text-lime" : "text-notice"}`}>
          {TEXT_NOTICES[text]}
        </p>
      ) : null}
      {invoice.email_after_finalize_at ? (
        <p role="status" className="mt-4 font-semibold text-notice">
          The customer wrote again on {timestamp(invoice.email_after_finalize_at)}, after this invoice was finalized. Read their email below. The
          invoice was not changed.
        </p>
      ) : null}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_26rem] 2xl:grid-cols-[minmax(0,1fr)_30rem]">
        <div className="flex min-w-0 flex-col gap-6">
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

          <section aria-labelledby="details-heading" className={cardClass}>
            <h2 id="details-heading" className="text-lg font-semibold">
              {isDraft ? "Invoice details" : "What was invoiced"}
            </h2>
            {isDraft ? (
              <form action={saveInvoiceAction} className="mt-4 flex flex-col gap-6">
                <input type="hidden" name="id" value={invoice.id} />

                <fieldset className="flex min-w-0 flex-col gap-3">
                  <legend className="font-semibold">Order details</legend>
                  <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
                    <label className={labelClass}>
                      Pickup or shipping
                      <select name="fulfillment" defaultValue={invoice.fulfillment ?? ""} className={selectClass}>
                        <option value="">Choose</option>
                        <option value="pickup">Pickup</option>
                        <option value="shipping">Shipping</option>
                      </select>
                    </label>
                    <DeadlineField saved={invoice.deadline} />
                    <label className={`${labelClass} sm:col-span-2`}>
                      Decoration details
                      <Input name="decoration" maxLength={200} defaultValue={invoice.decoration ?? ""} autoComplete="off" className={fieldClass} />
                    </label>
                  </div>
                </fieldset>

                <fieldset className="flex min-w-0 flex-col gap-3">
                  <legend className="font-semibold">Customer</legend>
                  <label className={labelClass}>
                    Choose a customer
                    <select name="customerId" defaultValue={invoice.customer_id ?? ""} className={selectClass}>
                      <option value={invoice.customer_id ?? ""}>{invoice.customer_id ? "Keep the customer below" : "Type a new customer below"}</option>
                      {invoice.customer_id ? <option value="new">Add a new customer from the details below</option> : null}
                      {customers
                        .filter((customer) => customer.id !== invoice.customer_id)
                        .map((customer) => (
                          <option key={customer.id} value={customer.id}>
                            {[customer.name, customer.company, customer.email].filter(Boolean).join(" · ") || "Unnamed customer"}
                          </option>
                        ))}
                    </select>
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
                    <label className={labelClass}>
                      Name
                      <Input name="customerName" maxLength={80} defaultValue={invoice.customer_name ?? ""} autoComplete="off" className={fieldClass} />
                    </label>
                    <label className={labelClass}>
                      Company (optional)
                      <Input name="customerCompany" maxLength={80} defaultValue={invoice.customer_company ?? ""} autoComplete="off" className={fieldClass} />
                    </label>
                    <label className={labelClass}>
                      Email
                      <Input name="customerEmail" type="email" maxLength={120} defaultValue={invoice.customer_email ?? ""} autoComplete="off" className={fieldClass} />
                    </label>
                    <label className={labelClass}>
                      Phone (optional)
                      <Input name="customerPhone" maxLength={30} defaultValue={invoice.customer_phone ?? ""} autoComplete="off" className={fieldClass} />
                    </label>
                  </div>
                  <AddressFields address={invoiceAddress(invoice)} />
                </fieldset>

                <fieldset className="flex min-w-0 flex-col gap-3">
                  <legend className="font-semibold">Line items</legend>
                  {fromQuote ? (
                    <>
                      <p className="text-sm text-slate">Copied from the approved quote. To change the pricing, change it on the quote, not here.</p>
                      <ItemTable items={invoice.items} />
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-slate">Leave a price blank if it isn&apos;t confirmed yet. To remove a line, clear its description, quantity and price.</p>
                      <LineItems
                        ssOn={isSsConfigured()}
                        initial={rows.map((item) => ({
                          description: item?.description ?? "",
                          style: item?.style ?? "",
                          quantity: item ? String(item.quantity) : "",
                          price: dollars(item?.unitCents),
                          fromEmail: item?.fromEmail ?? false,
                        }))}
                      />
                      <div className="grid gap-3 sm:grid-cols-3">
                        <label className={labelClass}>
                          Setup fee
                          <Input name="setupFee" inputMode="decimal" maxLength={12} defaultValue={dollars(extra(invoice.items, "setup"))} autoComplete="off" className={fieldClass} />
                        </label>
                        <label className={labelClass}>
                          Shipping charge
                          <Input name="shipping" inputMode="decimal" maxLength={12} defaultValue={dollars(extra(invoice.items, "shipping"))} autoComplete="off" className={fieldClass} />
                        </label>
                        <label className={labelClass}>
                          Discount (amount off)
                          <Input name="discount" inputMode="decimal" maxLength={12} defaultValue={dollars(extra(invoice.items, "discount"))} autoComplete="off" className={fieldClass} />
                        </label>
                      </div>
                    </>
                  )}
                </fieldset>

                <fieldset className="flex min-w-0 flex-col gap-3">
                  <legend className="font-semibold">Tax and notes</legend>
                  {fromQuote ? (
                    <p className="text-sm text-slate">Sales tax: {TAX_LABELS["in-quote"]}.</p>
                  ) : (
                    <div className="flex flex-col gap-2 text-sm">
                      <label className="flex items-center gap-2">
                        <input type="radio" name="taxTreatment" value="none" defaultChecked={invoice.tax_treatment === "none"} /> {TAX_LABELS.none}
                      </label>
                      <label className="flex items-center gap-2">
                        <input type="radio" name="taxTreatment" value="added" defaultChecked={invoice.tax_treatment === "added"} /> {TAX_LABELS.added}
                      </label>
                      <label className={`${labelClass} max-w-xs`}>
                        Sales tax amount (only if added)
                        <Input name="taxAmount" inputMode="decimal" maxLength={12} defaultValue={dollars(invoice.tax_cents)} autoComplete="off" className={fieldClass} />
                      </label>
                    </div>
                  )}
                  <label className={labelClass}>
                    Notes (the customer sees these on the invoice)
                    <textarea name="notes" maxLength={500} defaultValue={invoice.notes ?? ""} className={areaClass} />
                  </label>
                </fieldset>

                <div>
                  <Button type="submit" size="md">
                    Save draft
                  </Button>
                  <p className="mt-2 text-sm text-slate">Saving sends nothing. The preview updates when you save.</p>
                </div>
              </form>
            ) : (
              <div className="mt-4 flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="text-sm">
                    <p>
                      <span className="text-slate">Customer: </span>
                      {[invoice.customer_name, invoice.customer_company, invoice.customer_email, invoice.customer_phone].filter(Boolean).join(" · ") || "No details"}
                    </p>
                    <div className="mt-3 rounded-xl border border-line px-4 py-3">
                      <p className="text-xs font-semibold tracking-wider text-slate uppercase">Billing address</p>
                      {addressLines(invoiceAddress(invoice)).length ? (
                        addressLines(invoiceAddress(invoice)).map((line) => (
                          <p key={line} className="mt-1">
                            {line}
                          </p>
                        ))
                      ) : (
                        <p className="mt-1 text-slate">Not on file yet</p>
                      )}
                    </div>
                  </div>
                  {invoice.customer_id ? (
                    <Link href={`/admin/customers/${invoice.customer_id}?invoice=${invoice.id}`} className={buttonVariants({ size: "md", variant: "outline" })}>
                      Edit customer
                    </Link>
                  ) : null}
                </div>
                <ItemTable items={invoice.items} />
                <p className="text-sm text-slate">
                  {invoice.fulfillment === "pickup" ? "Pickup" : "Shipping"}
                  {invoice.deadline ? ` · needed by: ${/^\d{4}-\d{2}-\d{2}$/.test(invoice.deadline) ? calendarDay(invoice.deadline) : invoice.deadline}` : ""}
                  {invoice.decoration ? ` · ${invoice.decoration}` : ""}
                </p>
                {invoice.notes ? <p className="text-sm whitespace-pre-wrap">{invoice.notes}</p> : null}
              </div>
            )}
          </section>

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
        </div>

        <div className="flex flex-col gap-6">
          <section aria-labelledby="preview-heading" className={`${cardClass} border-lime`}>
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
                <form action={finalizeInvoiceAction} className="mt-5 flex flex-col gap-3">
                  <input type="hidden" name="id" value={invoice.id} />
                  <label className={labelClass}>
                    Payment due
                    <select name="dueDays" required defaultValue={invoice.due_days === null ? "" : String(invoice.due_days)} className={selectClass}>
                      <option value="">Choose</option>
                      {DUE_DAY_OPTIONS.map((days) => (
                        <option key={days} value={days}>
                          {days === 1 ? "The day after it is finalized" : `${days} days after it is finalized`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit" size="md" className="self-start" disabled={!readyToFinalize || !stripeOn}>
                    Finalize and get payment link
                  </Button>
                  <p className="text-sm text-slate">
                    {stripeOn
                      ? "Finalizing makes the invoice in Stripe and gives you its payment link. It can't be edited afterwards. Nothing is emailed until you send it. For a walk-in paying in person, finalize first, then record the payment below."
                      : "Billing is not switched on for this site yet, so invoices can be drafted but not finalized."}
                    {stripeOn && isStripeTestMode() ? " Stripe is in test mode: no real money moves." : ""}
                  </p>
                </form>
              </>
            ) : null}
          </section>

          {invoice.status === "open" || invoice.status === "paid" ? (
            <section aria-labelledby="copy-heading" className={cardClass}>
              <h2 id="copy-heading" className="text-lg font-semibold">
                Customer&apos;s copy
              </h2>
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
                  {invoice.status === "paid" ? "Stripe's invoice PDF" : "Print or download PDF"}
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

          {!isDraft ? (
            <section aria-labelledby="stripe-heading" className={cardClass}>
              <h2 id="stripe-heading" className="text-lg font-semibold">
                Stripe
              </h2>
              <dl className="mt-4 flex flex-col gap-2 text-sm">
                <div>
                  <dt className="text-slate">Stripe invoice ID</dt>
                  <dd className="font-semibold break-all">{invoice.stripe_invoice_id}</dd>
                </div>
                <div>
                  <dt className="text-slate">Status in Stripe</dt>
                  <dd className="font-semibold">{invoice.stripe_status ?? "Unknown"}</dd>
                </div>
                {invoice.stripe_url ? (
                  <div>
                    <dt className="text-slate">Payment link</dt>
                    <dd>
                      <a href={invoice.stripe_url} rel="noreferrer" className="font-semibold break-all text-lime hover:underline">
                        {invoice.stripe_url}
                      </a>
                    </dd>
                  </div>
                ) : null}
              </dl>
              <p className="mt-3 text-sm text-slate">
                Finalized {invoice.finalized_at ? timestamp(invoice.finalized_at) : ""}.{" "}
                {invoice.status === "paid"
                  ? `${invoice.paid_note ? `Paid outside Stripe (${invoice.paid_note}), recorded in Stripe` : "Stripe confirmed payment"} of ${formatCents(invoice.amount_paid_cents ?? 0)}${invoice.paid_at ? ` on ${timestamp(invoice.paid_at)}` : ""}.`
                  : invoice.status === "void"
                    ? `Voided${invoice.voided_at ? ` ${timestamp(invoice.voided_at)}` : ""}.`
                    : invoice.sent_at
                      ? `Emailed by Stripe on ${timestamp(invoice.sent_at)}.`
                      : "Not emailed yet."}
              </p>
              {invoice.status === "open" ? (
                <>
                  <p className="mt-2 text-sm text-slate">
                    This moves to Paid when Stripe says it was paid.{" "}
                    {isWebhookConfigured() ? "" : "Stripe is asked each time this page or the list is opened, because Stripe's notifications are not set up yet."}
                  </p>
                  <form action={recordPaymentAction} className="mt-5 border-t border-line pt-4">
                    <input type="hidden" name="id" value={invoice.id} />
                    <p className="text-sm font-semibold">Paid in person?</p>
                    <p className="mt-1 text-sm text-slate">
                      For cash, a check, Zelle, or a card run on another machine. Stripe marks it paid outside Stripe and charges nothing.
                    </p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className={labelClass}>
                        How they paid
                        <select name="method" defaultValue="" className={selectClass}>
                          <option value="">Choose</option>
                          {PAID_OUTSIDE_METHODS.map((method) => (
                            <option key={method} value={method}>
                              {method}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className={labelClass}>
                        Note (optional)
                        <Input name="note" maxLength={120} placeholder="Check number, who took it" autoComplete="off" className={fieldClass} />
                      </label>
                    </div>
                    <label className="mt-3 flex items-start gap-2 text-sm">
                      <input type="checkbox" name="confirm" value="yes" className="mt-1" />
                      <span>We have the full {formatCents(invoice.total_cents ?? 0)} in hand.</span>
                    </label>
                    <Button type="submit" size="md" className="mt-3">
                      Record payment
                    </Button>
                  </form>
                  <form action={voidInvoiceAction} className="mt-5 border-t border-line pt-4">
                    <input type="hidden" name="id" value={invoice.id} />
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" name="confirm" value="yes" className="mt-1" />
                      <span>Void this invoice. The customer will no longer be able to pay it.</span>
                    </label>
                    <Button type="submit" size="md" variant="destructive" className="mt-3">
                      Void invoice
                    </Button>
                  </form>
                </>
              ) : null}
            </section>
          ) : (
            <section aria-labelledby="delete-heading" className={cardClass}>
              <h2 id="delete-heading" className="text-lg font-semibold">
                Delete draft
              </h2>
              <form action={deleteInvoiceAction} className="mt-3">
                <input type="hidden" name="id" value={invoice.id} />
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="confirm" value="yes" className="mt-1" />
                  <span>Delete this unsent draft for good.</span>
                </label>
                <Button type="submit" size="md" variant="destructive" className="mt-3">
                  Delete draft
                </Button>
              </form>
            </section>
          )}
        </div>
      </div>
    </div>
    </AdminShell>
  );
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
