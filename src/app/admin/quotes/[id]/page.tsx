import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { ArrowLeft, Mail, MessageSquareText } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SALES_TAX_RATE } from "@/config/pricing";
import { PRICE_TEXT_START, businessToday } from "@/domain/pricing";
import { lineName } from "@/domain/quote-lines";
import { FOLLOW_UP_STAGE_LABELS, dialable, followUpStage, mailtoHref, smsHref, type FollowUpStage } from "@/domain/follow-up";
import { stockFollowUp } from "@/server/ai/follow-up";
import { requireAdmin } from "@/server/auth";
import { getGarmentOrder, getQuote, getQuoteSpend, listQuoteFiles } from "@/server/db";
import { getInvoiceForQuote } from "@/server/invoice-db";
import { isCustomerEmailConfigured } from "@/server/notify";
import { syncPayment } from "@/server/payments";
import { customerPayUrl, customerQuoteUrl } from "@/server/site-url";
import { agentPrice } from "@/server/agent-api";
import { isStripeConfigured } from "@/server/stripe";
import { isTwilioConfigured, shopTextNumber } from "@/server/twilio";

import {
  deleteQuoteAction,
  markPaidAction,
  rejectQuoteAction,
  resendQuoteEmailAction,
  sendPaymentLinkAction,
  updateContactAction,
  textFollowUpAction,
  writeFollowUpAction,
} from "../../actions";
import { AdminShell } from "../../admin-shell";
import { DueBadge } from "../../due-badge";
import { createInvoiceFromQuoteAction } from "../../invoices/actions";
import { INVOICE_STATUS_LABELS } from "../../invoices/labels";
import { quoteChecklist } from "../../quote-queue";
import { PriceForm } from "./price-form";
import { STATUS_BADGE_CLASSES, STATUS_LABELS, apiCost, calendarDay, decorationLine, jobTitle, money, timestamp } from "../../format";
import { listAttachments } from "@/server/attachments";
import { listAssistantTexts } from "@/server/sms-db";
import { FilesSection } from "../../attachments/files-section";
import { getJobForQuote, listAssignableStaff } from "@/server/production-db";
import { listOrdersForQuote } from "@/server/digitizing-db";
import { ProductionSection } from "./production-section";

export const metadata: Metadata = { title: "Quote" };

const ERRORS: Record<string, string> = {
  price: "Enter a price each above zero and a setup fee of zero or more.",
  state: "This quote was already decided, or the chat is still in progress.",
  contact: "That email address doesn't look right. Check it and save again.",
  "paid-amount": "Enter the amount the customer paid, above zero.",
  stripe: "Stripe is not set up on this site, so there is no payment link to send.",
  "delete-confirm": "Tick the box to confirm before deleting.",
  "delete-paid": "A paid order can't be deleted.",
  "text-empty": "Write a message before sending the text.",
  "invoice-state": "Only an approved, unpaid quote can be turned into an invoice.",
  "invoice-total": "The quote's lines did not add up to its approved total, so no invoice was made. Tell whoever looks after the site.",
};

const NOTICES: Record<string, string> = {
  emailed: "Quote email sent.",
  approved: "Quote approved and emailed to the customer.",
  "contact-saved": "Customer details saved.",
  "marked-paid": "Marked as paid.",
  "follow-up-ready": "Follow-up written from the conversation. Read it, then send it by text or email.",
  "follow-up-stock":
    "Follow-up ready, using the standard wording. The AI's version was not available or not usable this time.",
  "link-sent": "Payment link emailed to the customer. It also shows in their chat and on their quote page.",
  "link-released":
    "The payment link is now active and shows in the customer's chat and on their quote page, but it was not emailed. Either there is no email address or the send failed. Copy the link below and send it yourself.",
  "not-emailed":
    "The quote was not emailed. Either the customer gave no email address, email is not set up, or the send failed. Copy the customer link below and send it yourself.",
};

/** What happened to a text the page just sent. */
const TEXT_NOTICES: Record<string, string> = {
  sent: "Texted to the customer.",
  off: "Texting isn't set up yet, so no text was sent.",
  "no-phone": "No mobile number on file, so no text was sent.",
  "opted-out": "This customer replied STOP to texts, so no text was sent.",
  failed: "The text didn't go through. Try again in a minute.",
};

const cardClass = "scroll-mt-20 rounded-xl border border-line bg-charcoal p-5 md:p-6";
const termClass = "text-sm text-slate";
const contactFieldClass = "h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const subCardClass = "rounded-lg border border-line p-4";

/** A section heading with its step number in the page's flow. */
function StepHeading({ id, step, children, aside }: { id: string; step?: number; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id={id} className="flex items-center gap-2.5 text-base font-semibold">
        {step !== undefined ? (
          <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-full bg-raised text-xs font-semibold text-slate">
            {step}
          </span>
        ) : null}
        {children}
      </h2>
      {aside}
    </div>
  );
}

/** A job detail. Missing values are marked, so they read as a gap and not as data. */
function Detail({ term, value, children }: { term: string; value?: string | number | null; children?: React.ReactNode }) {
  const missing = children === undefined && (value === null || value === undefined || value === "");
  return (
    <div className="contents">
      <dt className={termClass}>{term}</dt>
      <dd className={missing ? "text-sm text-notice" : "font-medium break-words"}>{children ?? (missing ? "Not given" : value)}</dd>
    </div>
  );
}

export default async function AdminQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string; text?: string; files?: string; job?: string }>;
}) {
  const user = await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getQuote(id.data) : null;
  if (found === null) notFound();
  // Ask Stripe whether an approved quote has been paid since we last looked.
  const quote = await syncPayment(found);

  const { error, notice, text, files: filesResult, job: jobNotice } = await searchParams;
  const textNotice = text ? TEXT_NOTICES[text] : undefined;
  const jrPrice = agentPrice(quote);
  const textingOn = isTwilioConfigured();
  const customerPhone = dialable(quote.customer_phone);
  const message = error ? ERRORS[error] : undefined;
  const noticeText = notice ? NOTICES[notice] : undefined;
  const customerLink = quote.public_token ? customerQuoteUrl(quote.public_token) : null;
  const stripeOn = isStripeConfigured();
  const stage: FollowUpStage | null = followUpStage({ status: quote.status, paymentLinkSent: quote.payment_link_sent_at !== null });
  // A message written from the conversation is used while it still fits the stage. Otherwise the
  // ready-made wording for the stage is shown, so the Text and Email buttons always have something to send.
  const written =
    quote.follow_up_sms !== null && quote.follow_up_subject !== null && quote.follow_up_body !== null && quote.follow_up_stage === stage
      ? { sms: quote.follow_up_sms, emailSubject: quote.follow_up_subject, emailBody: quote.follow_up_body }
      : null;
  const followUp = written ?? stockFollowUp(quote);
  const textLink = followUp ? smsHref(quote.customer_phone, followUp.sms) : null;
  const emailLink = followUp ? mailtoHref(quote.customer_email, followUp.emailSubject, followUp.emailBody) : null;
  const [files, order, spend, invoice, attached, jrTexts] = await Promise.all([listQuoteFiles(quote.id), getGarmentOrder(quote.id), getQuoteSpend(quote.id), getInvoiceForQuote(quote.id), listAttachments("quote", [quote.id]), listAssistantTexts(quote.id)]);
  // An approved or paid quote is a job on the production side.
  const [production, assignable, digitizing] = quote.status === "approved" || quote.status === "paid" ? await Promise.all([getJobForQuote(quote.id), listAssignableStaff(), listOrdersForQuote(quote.id)]) : [null, [], []];
  const spendCalls = spend.reduce((sum, line) => sum + line.calls, 0);
  const mockups = files.filter((file) => file.kind === "mockup");
  const logo = files.find((file) => file.kind === "logo");
  const itemPhoto = files.find((file) => file.kind === "item");
  const ownItems = quote.garment_source === "customer-supplied";
  // The website shows its estimate on screen. By text, the customer only has one if it was texted.
  const sawEstimate = quote.source !== "text" || (quote.transcript ?? []).some((turn) => turn.role === "assistant" && turn.content.includes(PRICE_TEXT_START));
  const fileUrl = (name: string) => `/admin/files/${quote.id}/${name}`;
  const startingPerPiece = jrPrice?.perPiece ?? quote.per_piece_low;
  const hasPrice = quote.line_items !== null ? quote.line_items.some((line) => line.perPiece !== null) : startingPerPiece !== null;
  const checklist = quoteChecklist(quote, { paymentLinks: stripeOn, hasPrice });
  const hasArtwork = mockups.length > 0 || quote.artwork_path !== null || itemPhoto !== undefined || logo !== undefined;

  return (
    <AdminShell active="quotes">
      <div className="mx-auto max-w-6xl px-5 py-8 md:px-8 lg:py-10">
        <Link href={`/admin?status=${quote.status}`} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-slate hover:text-foreground">
          <ArrowLeft aria-hidden="true" className="size-4" />
          {STATUS_LABELS[quote.status]}
        </Link>

        <header className="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight break-words md:text-3xl">{jobTitle(quote)}</h1>
            <p className="mt-1.5 text-sm text-slate">
              <span className="font-medium text-foreground">{quote.customer_name ?? "No name yet"}</span>
              {" · "}Last updated {timestamp(quote.updated_at)}
            </p>
          </div>
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <span className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold ${STATUS_BADGE_CLASSES[quote.status]}`}>{STATUS_LABELS[quote.status]}</span>
            <p className="text-sm">
              <span className="text-slate">Needed by </span>
              <span className="font-medium">{calendarDay(quote.requested_date)}</span>
            </p>
            {quote.status !== "rejected" ? <DueBadge date={quote.requested_date} today={businessToday()} /> : null}
          </div>
        </header>

        {message ? (
          <p role="alert" className="mt-6 rounded-lg border border-danger/60 bg-danger/10 px-4 py-3 text-sm text-danger">
            {message}
          </p>
        ) : null}

        {noticeText ? (
          <p role="status" className="mt-6 rounded-lg border border-line-strong bg-raised/40 px-4 py-3 text-sm">
            {noticeText}
          </p>
        ) : null}
        {textNotice ? (
          <p role="status" className={`mt-2 text-sm font-medium ${text === "sent" ? "text-foreground" : "text-notice"}`}>
            {textNotice}
          </p>
        ) : null}

        {checklist.length > 0 ? (
          <section aria-labelledby="next-heading" className="mt-6 rounded-xl border border-line-strong bg-raised/30 p-5">
            <h2 id="next-heading" className="text-sm font-semibold">
              Next {checklist.length === 1 ? "step" : "steps"}
            </h2>
            {/* A plain list, so its order isn't confused with the numbered sections below. */}
            <ul className="mt-2 flex flex-col gap-1.5 text-sm">
              {checklist.map((item) => (
                <li key={item.text} className="flex items-start gap-2.5">
                  <span aria-hidden="true" className="mt-[0.45rem] size-1.5 shrink-0 rounded-full bg-slate" />
                  <a href={`#${item.anchor}`} className="underline decoration-line-strong underline-offset-4 hover:decoration-foreground">
                    {item.text}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {production ? (
          <div className="mt-6">
            <ProductionSection job={production.job} settings={production.settings} staff={assignable} digitizing={digitizing} ownGarments={ownItems} notice={jobNotice} />
          </div>
        ) : null}

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
          {/* The flow: what was asked, what it looks like, who it is for, then the price and the decision. */}
          <div className="flex min-w-0 flex-col gap-6">
            <section id="job" aria-labelledby="job-heading" className={cardClass}>
              <StepHeading id="job-heading" step={1}>
                Job
              </StepHeading>
              <dl className="mt-4 grid grid-cols-[minmax(6rem,8rem)_minmax(0,1fr)] gap-x-4 gap-y-2.5 sm:grid-cols-[9rem_minmax(0,1fr)]">
                {quote.line_items !== null ? (
                  <Detail term="Product">
                    <ul className="flex flex-col gap-1">
                      {quote.line_items.map((line, index) => (
                        <li key={index}>
                          {line.quantity} × {lineName(line)}
                        </li>
                      ))}
                    </ul>
                  </Detail>
                ) : (
                  <Detail term="Product" value={quote.product} />
                )}
                <Detail term="Garments">
                  {ownItems
                    ? "Customer is bringing their own"
                    : quote.garment_source === "we-supply"
                      ? `We supply${quote.suggested_style ? `: ${quote.suggested_style}` : ""}`
                      : (quote.suggested_style ?? <span className="text-sm text-notice">Not asked yet</span>)}
                </Detail>
                {quote.line_items === null ? <Detail term="Color" value={quote.garment_color} /> : null}
                <Detail term="Quantity" value={quote.quantity} />
                <Detail term="Sizes" value={quote.size_breakdown} />
                <Detail term="Decoration">
                  {quote.decoration_method === null ? <span className="text-sm text-notice">{decorationLine(quote)}</span> : decorationLine(quote)}
                </Detail>
                <Detail term="Artwork" value={quote.artwork} />
                <Detail term="Needed by">
                  {quote.requested_date === null ? (
                    <span className="text-sm text-notice">Not given</span>
                  ) : (
                    <>
                      {calendarDay(quote.requested_date)}
                      {quote.rush_percent ? <span className="font-normal text-notice"> · rush +{quote.rush_percent}%</span> : null}
                    </>
                  )}
                </Detail>
                <Detail term="Ship to ZIP" value={quote.destination_zip} />
                {quote.special_requirements ? <Detail term="Notes" value={quote.special_requirements} /> : null}
              </dl>
            </section>

            <section id="artwork" aria-labelledby="preview-heading" className={cardClass}>
              <StepHeading
                id="preview-heading"
                step={2}
                aside={
                  logo ? (
                    <a href={fileUrl(logo.file_name)} download className={buttonVariants({ size: "sm", variant: "outline" })}>
                      Download logo
                    </a>
                  ) : null
                }
              >
                Artwork and preview
              </StepHeading>
              {!hasArtwork ? <p className="mt-3 text-sm text-slate">No logo, artwork or preview in this request yet.</p> : null}
              {mockups.length > 0 ? (
                <div className="mt-4 flex flex-col gap-3">
                  {mockups.map((file) => (
                    // Served by our own signed-in route; next/image adds nothing here.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={file.file_name} src={fileUrl(file.file_name)} alt="AI-generated preview shown to the customer" className="w-full max-w-xl rounded-lg" />
                  ))}
                  <p className="text-sm text-slate">Preview the customer saw. They were told it is approximate and that the final proof comes from your team.</p>
                </div>
              ) : hasArtwork ? (
                <p className="mt-3 text-sm text-slate">No preview was made in this chat.</p>
              ) : null}
              {quote.artwork_path || itemPhoto ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {quote.artwork_path ? (
                    <figure>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={quote.artwork_path} alt="Artwork attached by your assistant" className="w-full rounded-lg" />
                      <figcaption className="mt-2 text-sm text-slate">Artwork attached by Jr. The customer sees it on their quote page once you approve.</figcaption>
                    </figure>
                  ) : null}
                  {itemPhoto ? (
                    <figure>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={fileUrl(itemPhoto.file_name)} alt="Photo the customer sent of their own item" className="w-full rounded-lg" />
                      <figcaption className="mt-2 text-sm text-slate">The customer&apos;s photo of their own item.</figcaption>
                    </figure>
                  ) : null}
                </div>
              ) : null}
            </section>

            <section id="customer" aria-labelledby="customer-heading" className={cardClass}>
              <StepHeading id="customer-heading" step={3}>
                Customer
              </StepHeading>
              {quote.customer_email === null && quote.customer_phone === null ? (
                <p className="mt-3 text-sm text-notice">No phone or email yet. Add one so the customer can get the quote.</p>
              ) : null}
              <form action={updateContactAction} className="mt-4 grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="id" value={quote.id} />
                <label className="flex flex-col gap-1.5 text-sm text-slate sm:col-span-2">
                  Name
                  <Input name="name" defaultValue={quote.customer_name ?? ""} maxLength={80} autoComplete="off" className={contactFieldClass} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm text-slate">
                  Email
                  <Input name="email" type="email" defaultValue={quote.customer_email ?? ""} maxLength={120} autoComplete="off" className={contactFieldClass} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm text-slate">
                  Phone
                  <Input name="phone" type="tel" defaultValue={quote.customer_phone ?? ""} maxLength={30} autoComplete="off" className={contactFieldClass} />
                </label>
                <div className="sm:col-span-2">
                  <Button type="submit" size="md" variant="outline">
                    Save customer details
                  </Button>
                </div>
              </form>
              {quote.billing_line1 ? (
                <div className="mt-5 border-t border-line pt-4 text-sm">
                  <p className="font-semibold">Billing details from the customer</p>
                  <p className="mt-1 text-slate">
                    {quote.company_name ? (
                      <>
                        {quote.company_name}
                        <br />
                      </>
                    ) : null}
                    {[quote.billing_line1, quote.billing_line2].filter(Boolean).join(", ")}
                    <br />
                    {quote.billing_city}, {quote.billing_state} {quote.billing_zip}
                  </p>
                </div>
              ) : null}
            </section>

            <section id="price" aria-labelledby="price-heading" className={cardClass}>
              <StepHeading id="price-heading" step={4}>
                {quote.status === "awaiting-approval" ? "Price and approval" : "Price"}
              </StepHeading>
              <p className="mt-2 text-sm text-slate">
                {quote.per_piece_low !== null
                  ? `${sawEstimate ? "The customer saw a starting estimate of" : "Not sent to the customer yet. The price rules give"} ${money(quote.per_piece_low)} to ${money(quote.per_piece_high)} each${quote.setup_fee ? ` plus ${money(quote.setup_fee)} setup` : ""}.`
                  : ownItems
                    ? "The customer was not shown an estimate, because they are bringing their own items. Price the decoration only."
                    : "The customer was not shown an estimate."}
              </p>
              {quote.source === "form" ? (
                <div className={`mt-4 ${subCardClass} text-sm`}>
                  <p className="font-semibold">Sent through the quote request form</p>
                  <p className="mt-1 text-slate">Their project details are under Conversation, and their files, if any, under Files.</p>
                </div>
              ) : null}
              {quote.source === "agent" || quote.agent_notes || quote.proposed_per_piece !== null ? (
                <div className={`mt-4 ${subCardClass} text-sm`}>
                  <p className="font-semibold">From your assistant (Jr)</p>
                  {quote.source === "agent" ? <p className="mt-1 text-slate">Jr created this request.</p> : null}
                  {jrPrice !== null ? (
                    <p className="mt-1">
                      {jrPrice.perPiece !== null ? `Jr priced this at ${money(jrPrice.perPiece)} each` : "Jr priced each line"}, setup {money(jrPrice.setupFee)}, shipping{" "}
                      {money(jrPrice.otherCharges)}
                      {jrPrice.total !== null ? `, ${money(jrPrice.total)} before sales tax` : ""}.{" "}
                      {quote.status === "awaiting-approval" ? "It is filled in below. Change it if you like: nothing reaches the customer until you approve." : ""}
                    </p>
                  ) : quote.status === "awaiting-approval" && quote.source === "agent" ? (
                    <p className="mt-1 text-slate">Jr has not priced it yet.</p>
                  ) : null}
                  {quote.agent_notes ? <p className="mt-1 whitespace-pre-wrap">{quote.agent_notes}</p> : null}
                </div>
              ) : null}

              {quote.status === "awaiting-approval" ? (
                <>
                  <PriceForm
                    quoteId={quote.id}
                    taxRate={SALES_TAX_RATE}
                    defaultSetupFee={(jrPrice?.setupFee ?? quote.setup_fee ?? 0).toFixed(2)}
                    defaultShipping={(jrPrice?.otherCharges ?? 0).toFixed(2)}
                    lines={
                      quote.line_items !== null
                        ? quote.line_items.map((line, index) => ({
                            name: `linePrice_${index}`,
                            label: `Price each for ${line.quantity} × ${lineName(line)} (USD)`,
                            quantity: line.quantity,
                            defaultPrice: line.perPiece?.toFixed(2) ?? "",
                            min: "0",
                          }))
                        : [
                            {
                              name: "perPiece",
                              label: `Price each (USD)${quote.quantity ? `, ${quote.quantity} pieces` : ""}`,
                              quantity: quote.quantity ?? 0,
                              defaultPrice: startingPerPiece?.toFixed(2) ?? "",
                              min: "0.01",
                            },
                          ]
                    }
                  />
                  <p className="mt-4 text-sm text-slate">
                    Sales tax is {Number((SALES_TAX_RATE * 100).toFixed(3))}% of the items and setup fee; shipping is not taxed. Untick it for a
                    customer who should not be charged tax.{" "}
                    {isCustomerEmailConfigured() && quote.customer_email
                      ? `Approving emails the quote to ${quote.customer_email}`
                      : "Approving creates a customer link for you to send, because the quote can't be emailed"}
                    {stripeOn ? ". The payment link is made at the same time and waits for you to send it." : ". Online payment is not set up yet."} No garments are
                    ordered.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-5">
                    <Button type="submit" form="approve-form" size="xl">
                      Approve and send quote
                    </Button>
                    <form action={rejectQuoteAction}>
                      <input type="hidden" name="id" value={quote.id} />
                      <Button type="submit" size="xl" variant="destructive">
                        Reject
                      </Button>
                    </form>
                  </div>
                </>
              ) : quote.status === "approved" || quote.status === "paid" ? (
                <>
                  <p className="mt-4 text-2xl font-semibold tabular-nums">
                    {money(quote.final_total)} <span className="text-base font-normal text-slate">final</span>
                  </p>
                  <p className="mt-1 text-sm text-slate">
                    {quote.final_items !== null && quote.final_items.length > 0
                      ? quote.final_items.map((line) => `${line.quantity} × ${line.description} at ${money(line.perPiece)}`).join("; ")
                      : `${money(quote.final_per_piece)} each`}
                    , {money(quote.final_setup_fee)} setup,{" "}
                    {quote.sales_tax !== null
                      ? `${money((quote.other_charges ?? 0) - quote.sales_tax)} shipping, ${money(quote.sales_tax)} sales tax.`
                      : `${money(quote.other_charges ?? 0)} shipping and tax.`} Approved {quote.decided_at ? timestamp(quote.decided_at) : ""}.
                  </p>
                  <p className={`mt-4 text-sm font-semibold ${quote.status === "paid" ? "text-lime" : "text-notice"}`}>
                    {quote.status === "paid"
                      ? `Paid ${money(quote.amount_paid)}${quote.paid_at ? ` on ${timestamp(quote.paid_at)}` : ""}${quote.paid_note ? ` (${quote.paid_note})` : ""}.`
                      : "Not paid yet."}
                  </p>
                  {quote.status === "approved" && quote.public_token ? (
                    <div className={`mt-4 ${subCardClass}`}>
                      <p className="text-sm font-semibold">Payment link</p>
                      {stripeOn ? (
                        <>
                          <p className="mt-1 text-sm break-all text-slate">{customerPayUrl(quote.public_token)}</p>
                          <p className="mt-2 text-sm text-slate">
                            {quote.payment_link_sent_at
                              ? `Sent to the customer on ${timestamp(quote.payment_link_sent_at)}. They can pay now, and the order moves to Paid by itself.`
                              : "Ready, but not sent. The customer cannot pay until you send it. Sending emails the link, shows it in their chat, and adds a pay button to their quote page."}
                          </p>
                          <form action={sendPaymentLinkAction} className="mt-3">
                            <input type="hidden" name="id" value={quote.id} />
                            <Button type="submit" size="md" variant={quote.payment_link_sent_at ? "outline" : "default"}>
                              {quote.payment_link_sent_at ? "Send payment link again" : "Send payment link to customer"}
                            </Button>
                          </form>
                        </>
                      ) : (
                        <p className="mt-1 text-sm text-slate">Stripe is not set up on this site, so no payment link can be made.</p>
                      )}
                    </div>
                  ) : null}
                  {quote.status === "approved" || invoice !== null ? (
                    <div className={`mt-4 ${subCardClass}`}>
                      <p className="text-sm font-semibold">Invoice</p>
                      {invoice !== null ? (
                        <p className="mt-1 text-sm text-slate">
                          <Link href={`/admin/invoices/${invoice.id}`} className="font-semibold text-foreground underline underline-offset-4 hover:text-lime">
                            Open invoice {invoice.number}
                          </Link>{" "}
                          ({INVOICE_STATUS_LABELS[invoice.status]})
                        </p>
                      ) : (
                        <form action={createInvoiceFromQuoteAction}>
                          <input type="hidden" name="quoteId" value={quote.id} />
                          <p className="mt-1 text-sm text-slate">
                            Makes an unsent invoice draft with this approved pricing, exactly as it is. Nothing is sent until you finalize it.
                          </p>
                          <Button type="submit" size="md" variant="outline" className="mt-3">
                            Create invoice
                          </Button>
                        </form>
                      )}
                    </div>
                  ) : null}
                  {quote.status === "approved" ? (
                    <form action={markPaidAction} className={`mt-4 ${subCardClass}`}>
                      <input type="hidden" name="id" value={quote.id} />
                      <p className="text-sm font-semibold">Paid another way?</p>
                      <p className="mt-1 text-sm text-slate">
                        Payments through the payment link above are picked up automatically. Use this for a link or invoice
                        you made yourself in Stripe, cash, or a card in person.
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="flex flex-col gap-1.5 text-sm text-slate">
                          Amount paid
                          <Input
                            name="amount"
                            type="number"
                            inputMode="decimal"
                            min="0.01"
                            step="0.01"
                            required
                            defaultValue={quote.final_total ?? undefined}
                            className={contactFieldClass}
                          />
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm text-slate">
                          How they paid (optional)
                          <Input name="note" maxLength={120} placeholder="Stripe link, cash, Zelle" autoComplete="off" className={contactFieldClass} />
                        </label>
                      </div>
                      <Button type="submit" size="md" variant="outline" className="mt-3">
                        Mark as paid
                      </Button>
                    </form>
                  ) : null}
                  <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4 text-sm text-slate">
                    <p>{quote.emailed_at ? `Quote emailed to ${quote.customer_email} on ${timestamp(quote.emailed_at)}.` : "Quote not emailed."}</p>
                    {customerLink ? (
                      <p>
                        Customer link:{" "}
                        <a href={customerLink} className="font-medium break-all text-foreground underline underline-offset-4 hover:text-lime">
                          {customerLink}
                        </a>
                      </p>
                    ) : null}
                  </div>
                  {quote.status === "approved" && quote.customer_email ? (
                    <form action={resendQuoteEmailAction} className="mt-3">
                      <input type="hidden" name="id" value={quote.id} />
                      <Button type="submit" size="md" variant="outline">
                        {quote.emailed_at ? "Send quote email again" : "Send quote email"}
                      </Button>
                    </form>
                  ) : null}
                </>
              ) : quote.status === "rejected" ? (
                <p className="mt-4 text-sm text-slate">Rejected {quote.decided_at ? timestamp(quote.decided_at) : ""}.</p>
              ) : (
                <p className="mt-4 text-sm text-slate">The chat isn&apos;t finished, so there is nothing to approve yet.</p>
              )}
            </section>
          </div>

          {/* Talking to the customer, and the records around the order. */}
          <div className="flex min-w-0 flex-col gap-6">
            {stage ? (
              <section id="follow-up" aria-labelledby="follow-up-heading" className={cardClass}>
                <StepHeading id="follow-up-heading">Follow up</StepHeading>
                <p className="mt-1 text-sm text-slate">{FOLLOW_UP_STAGE_LABELS[stage]}.</p>
                {followUp ? (
                  <>
                    <p className="mt-4 text-xs font-medium text-slate">{written ? "Written from the conversation" : "Standard message"}</p>
                    {textingOn && customerPhone ? (
                      <form action={textFollowUpAction} className="mt-2">
                        <input type="hidden" name="id" value={quote.id} />
                        <label htmlFor="follow-up-text" className="sr-only">
                          Text message
                        </label>
                        <textarea
                          id="follow-up-text"
                          name="body"
                          defaultValue={followUp.sms}
                          maxLength={600}
                          rows={5}
                          className="w-full rounded-lg border border-line-strong bg-raised/60 p-3.5 text-sm leading-relaxed text-foreground"
                        />
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                          <Button type="submit" size="md" variant="secondary">
                            <MessageSquareText aria-hidden="true" className="size-4" />
                            Send text
                          </Button>
                          <Link href={`/admin/texts?phone=${encodeURIComponent(customerPhone)}`} className="text-sm font-medium text-slate underline underline-offset-4 hover:text-foreground">
                            Texts with this customer
                          </Link>
                        </div>
                        <p className="mt-2 text-sm text-slate">
                          Sends from the shop&apos;s number{shopTextNumber() ? ` (${shopTextNumber()})` : ""}. Edit the message first if you like. Their replies show in the Texts tab.
                        </p>
                      </form>
                    ) : (
                      <p className="mt-2 rounded-lg border border-line bg-raised/60 p-3.5 text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{followUp.sms}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {textLink ? (
                        <a href={textLink} className={buttonVariants({ size: "md", variant: "outline" })}>
                          <MessageSquareText aria-hidden="true" className="size-4" />
                          {textingOn && customerPhone ? "Text from my phone" : "Text"}
                        </a>
                      ) : null}
                      {emailLink ? (
                        <a href={emailLink} className={buttonVariants({ size: "md", variant: "outline" })}>
                          <Mail aria-hidden="true" className="size-4" />
                          Email
                        </a>
                      ) : null}
                    </div>
                    <p className="mt-2 text-sm text-slate">
                      {textLink || emailLink
                        ? "Opens your own text or mail app with the message filled in. Nothing is sent until you send it there."
                        : "Add a phone number or an email above and save, then you can send this."}
                      {!textLink && emailLink ? " Add a phone number above to text it." : ""}
                      {textLink && !emailLink ? " Add an email above to email it." : ""}
                    </p>
                  </>
                ) : null}
                <form action={writeFollowUpAction} className="mt-3">
                  <input type="hidden" name="id" value={quote.id} />
                  <Button type="submit" size="md" variant="ghost" className="-ml-2.5">
                    {written ? "Write a new one" : "Write it from the conversation"}
                  </Button>
                </form>
              </section>
            ) : null}

            <section aria-labelledby="chat-heading" className={cardClass}>
              <StepHeading id="chat-heading">Conversation</StepHeading>
              {quote.transcript && quote.transcript.length > 0 ? (
                <ol tabIndex={0} aria-label="Conversation messages" className="mt-4 flex max-h-[32rem] flex-col gap-2.5 overflow-y-auto pr-1">
                  {quote.transcript.map((turn, index) => (
                    <li
                      key={index}
                      className={turn.role === "user" ? "ml-6 rounded-lg bg-raised px-3.5 py-2.5" : "mr-6 rounded-lg border border-line px-3.5 py-2.5 text-slate"}
                    >
                      <span className="block text-xs font-medium">{turn.role === "user" ? "Customer" : "Assistant"}</span>
                      <span className="mt-1 block text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{turn.content}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <>
                  <p className="mt-3 text-sm text-slate">
                    {quote.source === "form"
                      ? "Project details the customer wrote in the quote request form:"
                      : "This chat was saved before full conversations were recorded, so only the customer\u2019s side is here."}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed whitespace-pre-line text-slate [overflow-wrap:anywhere]">{quote.conversation ?? "Nothing saved."}</p>
                </>
              )}
              {jrTexts.length > 0 ? (
                <>
                  <h3 className="mt-6 text-sm font-semibold">Texts Jr sent about this quote</h3>
                  <ol className="mt-3 flex flex-col gap-2.5">
                    {jrTexts.map((sent) => (
                      <li key={sent.id} className="mr-6 rounded-lg border border-line px-3.5 py-2.5 text-slate">
                        <span className="block text-xs font-medium">
                          Jr, by text to {sent.phone} · {timestamp(sent.created_at)}
                        </span>
                        <span className="mt-1 block text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{sent.body}</span>
                      </li>
                    ))}
                  </ol>
                </>
              ) : null}
            </section>

            <section aria-labelledby="order-heading" className={cardClass}>
              <StepHeading
                id="order-heading"
                aside={
                  <span className="inline-flex h-6 items-center rounded-full bg-raised px-2.5 text-xs font-medium text-slate">
                    {order ? "Draft, not sent" : ownItems ? "Not needed" : "No draft yet"}
                  </span>
                }
              >
                Garment order
              </StepHeading>
              {order ? (
                <dl className="mt-4 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-2">
                  <Detail term="Style" value={order.style ?? "Not chosen"} />
                  <Detail term="Color" value={order.color} />
                  <Detail term="Quantity" value={order.quantity} />
                  <Detail term="Sizes" value={order.size_breakdown} />
                </dl>
              ) : null}
              <p className="mt-4 text-sm text-slate">
                {ownItems ? "The customer is bringing their own items, so there are no blanks to order." : "Blanks are ordered by hand. Check S&S stock and your cost in the Blanks tab."}
              </p>
            </section>

            <FilesSection ownerType="quote" ownerId={quote.id} files={attached} result={filesResult} />

            {user.role === "owner" ? (
              <section aria-labelledby="spend-heading" className={cardClass}>
                <StepHeading id="spend-heading" aside={<p className="font-semibold tabular-nums">{apiCost(spend.reduce((sum, line) => sum + line.cost, 0))}</p>}>
                  AI cost of this request
                </StepHeading>
                {spendCalls === 0 ? (
                  <p className="mt-3 text-sm text-slate">Nothing recorded. This request is from before costs were tracked.</p>
                ) : (
                  <dl className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
                    {spend
                      .filter((line) => line.calls > 0)
                      .map((line) => (
                        <div key={line.kind} className="contents">
                          <dt className="text-slate">
                            {line.kind === "chat" ? "Chat replies" : line.kind === "mockup" ? "Logo previews" : line.kind === "followup" ? "Follow-up messages" : "Reviews"} ({line.calls})
                            {line.unpriced > 0 ? `, ${line.unpriced} not priced` : ""}
                          </dt>
                          <dd className="text-right font-semibold tabular-nums">{apiCost(line.cost)}</dd>
                        </div>
                      ))}
                  </dl>
                )}
                <p className="mt-3 text-sm text-slate">
                  An estimate from OpenAI&apos;s reported usage.{" "}
                  <Link href="/admin/spend" className="font-medium text-foreground underline underline-offset-4 hover:text-lime">
                    All API spend
                  </Link>
                </p>
              </section>
            ) : null}

            {quote.status === "paid" ? null : (
              <section aria-labelledby="delete-heading" className="rounded-xl border border-danger/30 p-5 md:p-6">
                <h2 id="delete-heading" className="text-base font-semibold">
                  Delete this request
                </h2>
                <p className="mt-2 text-sm text-slate">
                  Removes the request, its conversation and its images for good. This cannot be undone.
                  {quote.public_token ? " The customer's quote and payment links will stop working." : ""}
                </p>
                <form action={deleteQuoteAction} className="mt-4 flex flex-wrap items-center gap-4">
                  <input type="hidden" name="id" value={quote.id} />
                  <label className="flex min-h-11 items-center gap-2.5 text-sm">
                    <input type="checkbox" name="confirm" value="yes" required className="size-5 accent-[var(--sde-danger)]" />
                    Yes, delete it permanently
                  </label>
                  <Button type="submit" size="md" variant="destructive">
                    Delete request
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
