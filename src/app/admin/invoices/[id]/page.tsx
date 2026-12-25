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
import { draftFields, fieldId } from "../draft-form";
import { DeadlineField } from "./deadline-field";
import { Checklist, DraftEditor, DraftForm, Field, FieldNote, FinalizeButton, LivePreview, ReviewButton, SaveButton, SectionNav } from "./draft-editor";
import { LineItems } from "./line-items";
import { TotalsList } from "./totals-list";
import { AdminShell } from "../../admin-shell";
import { PageHeader, badgeClass, cardClass, pageClass } from "../../page-ui";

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

const fieldClass = "h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const selectClass = "h-11 w-full rounded-lg border border-line-strong bg-raised/60 px-3 text-base text-foreground";
const areaClass = "min-h-20 w-full rounded-lg border border-line-strong bg-raised/60 px-3.5 py-2.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm text-slate";
/** Empty lines under the ones already there. "Add a line" adds more. */
const BLANK_ROWS = 1;

const invoiceAddress = (invoice: InvoiceRow) => ({
  line1: invoice.customer_address_line1,
  line2: invoice.customer_address_line2,
  city: invoice.customer_city,
  state: invoice.customer_state,
  postalCode: invoice.customer_postal_code,
});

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
  const fields = draftFields(invoice);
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
  const others = customers.filter((customer) => customer.id !== invoice.customer_id);
  const columns = "mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start";
  /** A draft's checklist, section links and preview follow the form as it is typed. */
  const layout = (children: React.ReactNode) =>
    isDraft ? (
      <DraftEditor saved={draft} fields={fields} customers={Object.fromEntries(others.map(({ id: key, name, email }) => [key, { name, email }]))} stripeOn={stripeOn}>
        <SectionNav />
        <div className={columns}>{children}</div>
      </DraftEditor>
    ) : (
      <div className={columns}>{children}</div>
    );
  const rows: Array<InvoiceItem | null> = isDraft && !fromQuote ? [...goods, ...Array.from({ length: BLANK_ROWS }, () => null)] : goods;

  return (
    <AdminShell active="invoices">
    <div className={pageClass}>
      <PageHeader
        title={`Invoice ${invoice.number}`}
        back={{ href: "/admin/invoices", label: "All invoices" }}
        badges={
          <>
            <span className={`${badgeClass} ${INVOICE_BADGE_CLASSES[invoice.status]}`}>{INVOICE_STATUS_LABELS[invoice.status]}</span>
            {isDraft && invoice.needs_review ? <span className={`${badgeClass} bg-notice/15 text-notice`}>Needs review</span> : null}
          </>
        }
        action={
          invoice.status !== "void" ? (
            <div className="flex flex-wrap gap-3">
              <Link href={`/admin/invoices/${invoice.id}/slip`} className={buttonVariants({ size: "md", variant: "outline" })}>
                Order slip
              </Link>
              <Link href={`/admin/invoices/${invoice.id}/production`} className={buttonVariants({ size: "md", variant: "outline" })}>
                Production slip
              </Link>
            </div>
          ) : null
        }
      >
        {SOURCE_LABELS[invoice.source]}
        {invoice.email_kind ? ` · read as: ${EMAIL_KIND_LABELS[invoice.email_kind]}` : ""}
        {` · created ${timestamp(invoice.created_at)}`}
        {invoice.quote_id ? (
          <>
            {" · "}
            <Link href={`/admin/quotes/${invoice.quote_id}`} className="font-medium text-foreground underline underline-offset-4">
              Open the quote
            </Link>
          </>
        ) : null}
      </PageHeader>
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

      {layout(
        <>
        <div className="flex min-w-0 flex-col gap-6">
          {emails.length > 0 ? (
            <details open={isDraft && invoice.needs_review} className={cardClass}>
              <summary className="cursor-pointer text-lg font-semibold">
                Source email{emails.length > 1 ? "s" : ""}
                <span className="ml-2 text-sm font-normal text-slate">{emails[0]?.from_email ?? emails[0]?.from_name ?? ""}</span>
              </summary>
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
            </details>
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
            <DraftForm action={saveInvoiceAction}>
              <input type="hidden" name="id" value={invoice.id} />

              <Part id="order" title="Order details">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field name="fulfillment" label="Pickup or shipping">
                    <select id={fieldId("fulfillment")} name="fulfillment" defaultValue={fields.fulfillment} className={selectClass}>
                      <option value="">Choose</option>
                      <option value="pickup">Pickup</option>
                      <option value="shipping">Shipping</option>
                    </select>
                  </Field>
                  <DeadlineField saved={invoice.deadline} />
                  <Field name="decoration" label="Decoration details" className="sm:col-span-2">
                    <Input id={fieldId("decoration")} name="decoration" maxLength={200} defaultValue={fields.decoration} autoComplete="off" className={fieldClass} />
                  </Field>
                </div>
              </Part>

              <Part id="customer" title="Customer">
                <Field name="customerId" label="Choose a customer">
                  <select id={fieldId("customerId")} name="customerId" defaultValue={fields.customerId} className={selectClass}>
                    <option value={fields.customerId}>{invoice.customer_id ? "Keep the customer below" : "Type a new customer below"}</option>
                    {invoice.customer_id ? <option value="new">Add a new customer from the details below</option> : null}
                    {others.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {[customer.name, customer.company, customer.email].filter(Boolean).join(" · ") || "Unnamed customer"}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field name="customerName" label="Name">
                    <Input id={fieldId("customerName")} name="customerName" maxLength={80} defaultValue={fields.customerName} autoComplete="off" className={fieldClass} />
                  </Field>
                  <Field name="customerCompany" label="Company (optional)">
                    <Input id={fieldId("customerCompany")} name="customerCompany" maxLength={80} defaultValue={fields.customerCompany} autoComplete="off" className={fieldClass} />
                  </Field>
                  <Field name="customerEmail" label="Email">
                    <Input id={fieldId("customerEmail")} name="customerEmail" type="email" maxLength={120} defaultValue={fields.customerEmail} autoComplete="off" className={fieldClass} />
                  </Field>
                  <Field name="customerPhone" label="Phone (optional)">
                    <Input id={fieldId("customerPhone")} name="customerPhone" maxLength={30} defaultValue={fields.customerPhone} autoComplete="off" className={fieldClass} />
                  </Field>
                </div>
                <AddressFields address={invoiceAddress(invoice)} />
              </Part>

              <Part
                id="items"
                title="Line items"
                help={
                  fromQuote
                    ? "Copied from the approved quote. To change the pricing, change it on the quote, not here."
                    : "Leave a price blank if it isn't confirmed yet. To remove a line, clear its description, quantity and price."
                }
              >
                {fromQuote ? (
                  <ItemTable items={invoice.items} />
                ) : (
                  <>
                    <LineItems
                      ssOn={isSsConfigured()}
                      initial={rows.map((item, index) => ({
                        description: fields[`desc_${index}`] ?? "",
                        style: fields[`style_${index}`] ?? "",
                        quantity: fields[`qty_${index}`] ?? "",
                        price: fields[`price_${index}`] ?? "",
                        fromEmail: item?.fromEmail ?? false,
                      }))}
                    />
                    <div className="grid gap-4 sm:grid-cols-3">
                      {[
                        { name: "setupFee", label: "Setup fee" },
                        { name: "shipping", label: "Shipping charge" },
                        { name: "discount", label: "Discount (amount off)" },
                      ].map(({ name, label }) => (
                        <Field key={name} name={name} label={label}>
                          <Input id={fieldId(name)} name={name} inputMode="decimal" maxLength={12} defaultValue={fields[name] ?? ""} autoComplete="off" className={fieldClass} />
                        </Field>
                      ))}
                    </div>
                  </>
                )}
              </Part>

              <Part id="terms" title="Tax and payment terms">
                {fromQuote ? (
                  <p className="text-sm text-slate">Sales tax: {TAX_LABELS["in-quote"]}.</p>
                ) : (
                  <>
                    <fieldset id={fieldId("taxTreatment")} className="flex flex-col gap-3 text-sm">
                      <legend className="mb-2 text-slate">Sales tax</legend>
                      {(["none", "added"] as const).map((treatment) => (
                        <label key={treatment} className="flex items-center gap-3">
                          <input type="radio" name="taxTreatment" value={treatment} defaultChecked={invoice.tax_treatment === treatment} className="size-4 accent-lime" /> {TAX_LABELS[treatment]}
                        </label>
                      ))}
                      <FieldNote name="taxTreatment" />
                    </fieldset>
                    <Field name="taxAmount" label="Sales tax amount (only if added)" className="max-w-xs">
                      <Input id={fieldId("taxAmount")} name="taxAmount" inputMode="decimal" maxLength={12} defaultValue={fields.taxAmount} autoComplete="off" className={fieldClass} />
                    </Field>
                  </>
                )}
                <Field name="dueDays" label="Payment due" className="max-w-xs">
                  <select id={fieldId("dueDays")} name="dueDays" defaultValue={fields.dueDays} className={selectClass}>
                    <option value="">Choose</option>
                    {DUE_DAY_OPTIONS.map((days) => (
                      <option key={days} value={days}>
                        {days === 1 ? "The day after it is finalized" : `${days} days after it is finalized`}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field name="notes" label="Notes (the customer sees these on the invoice)">
                  <textarea id={fieldId("notes")} name="notes" maxLength={500} defaultValue={fields.notes} className={areaClass} />
                </Field>
              </Part>

              <div>
                <Button type="submit" size="md" variant="outline">
                  Save draft
                </Button>
                <p className="mt-2 text-sm text-slate">Saving sends nothing.</p>
              </div>
            </DraftForm>
          ) : (
            <section aria-labelledby="details-heading" className={cardClass}>
              <h2 id="details-heading" className="text-lg font-semibold">
                What was invoiced
              </h2>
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
            </section>
          )}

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

        <div className={`flex min-w-0 flex-col gap-6 ${isDraft ? "xl:sticky xl:top-16 xl:max-h-[calc(100vh-5rem)] xl:overflow-y-auto" : ""}`}>
          {isDraft ? (
            <>
              <section aria-labelledby="preview-heading" className={cardClass}>
                <LivePreview />
                <div className="mt-5">
                  <SaveButton />
                </div>
                <form action={finalizeInvoiceAction} className="mt-3">
                  <input type="hidden" name="id" value={invoice.id} />
                  <FinalizeButton>
                    Finalizing makes the invoice in Stripe and gives you its payment link. It can&apos;t be edited afterwards. Nothing is emailed until you send it. For a walk-in paying in person, finalize first, then record the payment.
                    {isStripeTestMode() ? " Stripe is in test mode: no real money moves." : ""}
                  </FinalizeButton>
                </form>
              </section>
              <section aria-labelledby="checklist-heading" className={cardClass}>
                <Checklist />
                {invoice.needs_review ? (
                  <form action={markReviewedAction} className="mt-3 border-t border-line pt-4">
                    <input type="hidden" name="id" value={invoice.id} />
                    <label className="flex items-start gap-3 text-sm">
                      <input id={fieldId("review")} type="checkbox" name="confirm" value="yes" className="mt-0.5 size-4 shrink-0 accent-lime" />
                      <span>I checked this draft against the {invoice.source === "text" ? "conversation" : "email"}, and the customer has placed this order.</span>
                    </label>
                    <ReviewButton />
                  </form>
                ) : null}
              </section>
            </>
          ) : (
            <section aria-labelledby="preview-heading" className={cardClass}>
              <h2 id="preview-heading" className="text-lg font-semibold">
                Total
              </h2>
              <TotalsList draft={draft} finalCents={invoice.total_cents} />
            </section>
          )}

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
                <Button type="submit" size="md" variant={invoice.sent_at || invoice.status === "paid" ? "outline" : "default"} className="mt-3">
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
                    <Button type="submit" size="md" variant="outline" className="mt-3">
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
            <details className={cardClass}>
              <summary className="cursor-pointer text-sm font-medium text-slate hover:text-foreground">Delete this draft</summary>
              <form action={deleteInvoiceAction} className="mt-4">
                <input type="hidden" name="id" value={invoice.id} />
                <label className="flex items-start gap-3 text-sm">
                  <input type="checkbox" name="confirm" value="yes" className="mt-0.5 size-4 shrink-0" />
                  <span>Delete this unsent draft for good.</span>
                </label>
                <Button type="submit" size="md" variant="destructive" className="mt-3">
                  Delete draft
                </Button>
              </form>
            </details>
          )}
        </div>
        </>,
      )}
    </div>
    </AdminShell>
  );
}

/** One part of the draft form, with the id the section links go to. */
function Part({ id, title, help, children }: { id: string; title: string; help?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`${cardClass} scroll-mt-32 lg:scroll-mt-16`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        {title}
      </h2>
      {help ? <p className="mt-1 text-sm text-slate">{help}</p> : null}
      <div className="mt-4 flex flex-col gap-4">{children}</div>
    </section>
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
