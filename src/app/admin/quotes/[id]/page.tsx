import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Mail, MessageSquareText } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SALES_TAX_RATE } from "@/config/pricing";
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
import { createInvoiceFromQuoteAction } from "../../invoices/actions";
import { INVOICE_STATUS_LABELS } from "../../invoices/labels";
import { PriceForm } from "./price-form";
import { STATUS_BADGE_CLASSES, STATUS_LABELS, apiCost, calendarDay, decorationLine, jobTitle, money, timestamp } from "../../format";
import { listAttachments } from "@/server/attachments";
import { listAssistantTexts } from "@/server/sms-db";
import { FilesSection } from "../../attachments/files-section";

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

const cardClass = "rounded-2xl border border-line bg-charcoal p-6";
const termClass = "text-slate";
const contactFieldClass = "h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";

export default async function AdminQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string; text?: string; files?: string }>;
}) {
  const user = await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getQuote(id.data) : null;
  if (found === null) notFound();
  // Ask Stripe whether an approved quote has been paid since we last looked.
  const quote = await syncPayment(found);

  const { error, notice, text, files: filesResult } = await searchParams;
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
  const spendCalls = spend.reduce((sum, line) => sum + line.calls, 0);
  const mockups = files.filter((file) => file.kind === "mockup");
  const logo = files.find((file) => file.kind === "logo");
  const itemPhoto = files.find((file) => file.kind === "item");
  const ownItems = quote.garment_source === "customer-supplied";
  const fileUrl = (name: string) => `/admin/files/${quote.id}/${name}`;

  return (
    <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <Link href="/admin" className="text-sm font-semibold text-lime hover:underline">
        Back to quotes
      </Link>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="display-type text-title">{jobTitle(quote)}</h1>
          <p className="mt-2 text-slate">
            {quote.customer_name ? `For ${quote.customer_name}. ` : ""}Last updated {timestamp(quote.updated_at)}.
          </p>
        </div>
        <span className={`inline-flex h-8 items-center rounded-full px-3.5 text-sm font-semibold ${STATUS_BADGE_CLASSES[quote.status]}`}>
          {STATUS_LABELS[quote.status]}
        </span>
      </div>

      {message ? (
        <p role="alert" className="mt-6 rounded-lg border border-danger px-4 py-3 text-danger">
          {message}
        </p>
      ) : null}

      {noticeText ? (
        <p role="status" className="mt-6 rounded-lg border border-line-strong px-4 py-3">
          {noticeText}
        </p>
      ) : null}
      {textNotice ? (
        <p role="status" className={`mt-2 font-semibold ${text === "sent" ? "text-lime" : "text-notice"}`}>
          {textNotice}
        </p>
      ) : null}

      <div className="mt-8 flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[1_1_22rem] flex-col gap-6">
          <section aria-labelledby="preview-heading" className={cardClass}>
            <h2 id="preview-heading" className="text-lg font-semibold">
              Preview the customer saw
            </h2>
            {mockups.length === 0 ? (
              <p className="mt-4 text-slate">No preview was made in this chat.</p>
            ) : (
              <div className="mt-4 flex flex-col gap-4">
                {mockups.map((file) => (
                  // Served by our own signed-in route; next/image adds nothing here.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={file.file_name} src={fileUrl(file.file_name)} alt="AI-generated preview shown to the customer" className="w-full rounded-xl" />
                ))}
                <p className="text-sm text-slate">
                  The customer was told this preview is approximate and that the final proof comes from your team.
                </p>
              </div>
            )}
            {quote.artwork_path ? (
              <figure className="mt-5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={quote.artwork_path} alt="Artwork attached by your assistant" className="w-full rounded-xl" />
                <figcaption className="mt-2 text-sm text-slate">Artwork attached by Jr. The customer sees it on their quote page once you approve.</figcaption>
              </figure>
            ) : null}
            {itemPhoto ? (
              <figure className="mt-5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(itemPhoto.file_name)} alt="Photo the customer sent of their own item" className="w-full rounded-xl" />
                <figcaption className="mt-2 text-sm text-slate">The customer&apos;s photo of their own item.</figcaption>
              </figure>
            ) : null}
            {logo ? (
              <a href={fileUrl(logo.file_name)} download className={`${buttonVariants({ size: "md", variant: "outline" })} mt-4`}>
                Download logo
              </a>
            ) : null}
          </section>

          <section aria-labelledby="customer-heading" className={cardClass}>
            <h2 id="customer-heading" className="text-lg font-semibold">
              Customer
            </h2>
            <form action={updateContactAction} className="mt-4 flex flex-col gap-3">
              <input type="hidden" name="id" value={quote.id} />
              <label className="flex flex-col gap-1.5 text-sm text-slate">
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
              <div>
                <Button type="submit" size="md" variant="outline">
                  Save customer details
                </Button>
              </div>
            </form>
            <p className="mt-4 text-sm text-slate">Ship to ZIP: {quote.destination_zip ?? "not given"}</p>
            {quote.source === "form" ? (
              <div className="mt-4 rounded-xl border border-line p-4 text-sm">
                <p className="font-semibold">Sent through the quote request form</p>
                <p className="mt-1 text-slate">
                  {quote.garment_source === "customer-supplied" ? "They are providing the items." : quote.garment_source === "we-supply" ? "They are not providing the items." : "They did not say whether they are providing the items."}{" "}
                  Their project details are under Full conversation, and their files, if any, under Files.
                </p>
              </div>
            ) : null}
            {quote.source === "agent" || quote.agent_notes || quote.proposed_per_piece !== null ? (
              <div className="mt-4 rounded-xl border border-line p-4 text-sm">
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
            {stage ? (
              <div id="follow-up" className="mt-5 scroll-mt-24 border-t border-line pt-5">
                <p className="font-semibold">Follow up</p>
                <p className="mt-1 text-sm text-slate">{FOLLOW_UP_STAGE_LABELS[stage]}.</p>
                {followUp ? (
                  <>
                    <p className="mt-3 text-xs font-semibold tracking-wider text-slate uppercase">
                      {written ? "Written from the conversation" : "Standard message"}
                    </p>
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
                          rows={4}
                          className="w-full rounded-xl border border-line-strong bg-raised/60 p-4 text-sm leading-relaxed text-foreground"
                        />
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                          <Button type="submit" size="md">
                            <MessageSquareText aria-hidden="true" className="size-4" />
                            Send text
                          </Button>
                          <Link href={`/admin/texts?phone=${encodeURIComponent(customerPhone)}`} className="text-sm font-semibold text-lime hover:underline">
                            Texts with this customer
                          </Link>
                        </div>
                        <p className="mt-2 text-sm text-slate">
                          Sends from the shop&apos;s number{shopTextNumber() ? ` (${shopTextNumber()})` : ""}. Edit the message first if you like. Their replies show in the Texts tab.
                        </p>
                      </form>
                    ) : (
                      <p className="mt-2 rounded-xl border border-line bg-raised/60 p-4 text-sm leading-relaxed whitespace-pre-line">
                        {followUp.sms}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-3">
                      {textLink ? (
                        <a href={textLink} className={buttonVariants({ size: "md", variant: textingOn && customerPhone ? "outline" : "default" })}>
                          <MessageSquareText aria-hidden="true" className="size-4" />
                          {textingOn && customerPhone ? "Text from my phone" : "Text"}
                        </a>
                      ) : null}
                      {emailLink ? (
                        <a href={emailLink} className={buttonVariants({ size: "md" })}>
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
                  <Button type="submit" size="md" variant="outline">
                    {written ? "Write a new one" : "Write it from the conversation"}
                  </Button>
                </form>
              </div>
            ) : null}
            {quote.billing_line1 ? (
              <div className="mt-4 border-t border-line pt-4 text-sm">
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

          <section aria-labelledby="chat-heading" className={cardClass}>
            <h2 id="chat-heading" className="text-lg font-semibold">
              Full conversation
            </h2>
            {quote.transcript && quote.transcript.length > 0 ? (
              <ol className="mt-4 flex max-h-[36rem] flex-col gap-2.5 overflow-y-auto pr-1">
                {quote.transcript.map((turn, index) => (
                  <li
                    key={index}
                    className={
                      turn.role === "user"
                        ? "ml-6 rounded-xl bg-raised px-3.5 py-2.5"
                        : "mr-6 rounded-xl border border-line px-3.5 py-2.5 text-slate"
                    }
                  >
                    <span className="block text-xs font-semibold tracking-wider uppercase">
                      {turn.role === "user" ? "Customer" : "Assistant"}
                    </span>
                    <span className="mt-1 block text-sm leading-relaxed whitespace-pre-line">{turn.content}</span>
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
                <p className="mt-3 text-sm leading-relaxed whitespace-pre-line text-slate">{quote.conversation ?? "Nothing saved."}</p>
              </>
            )}
            {jrTexts.length > 0 ? (
              <>
                <h3 className="mt-6 text-sm font-semibold">Texts Jr sent about this quote</h3>
                <ol className="mt-3 flex flex-col gap-2.5">
                  {jrTexts.map((sent) => (
                    <li key={sent.id} className="mr-6 rounded-xl border border-line px-3.5 py-2.5 text-slate">
                      <span className="block text-xs font-semibold tracking-wider uppercase">
                        Jr, by text to {sent.phone} · {timestamp(sent.created_at)}
                      </span>
                      <span className="mt-1 block text-sm leading-relaxed whitespace-pre-line">{sent.body}</span>
                    </li>
                  ))}
                </ol>
              </>
            ) : null}
          </section>
        </div>

        <div className="flex min-w-0 flex-[999_1_32rem] flex-col gap-6">
          <section aria-labelledby="job-heading" className={cardClass}>
            <h2 id="job-heading" className="text-lg font-semibold">
              Job
            </h2>
            <dl className="mt-4 grid grid-cols-[9rem_minmax(0,1fr)] gap-x-4 gap-y-2.5">
              <dt className={termClass}>Product</dt>
              <dd className="font-semibold">
                {quote.line_items !== null ? (
                  <ul className="flex flex-col gap-1">
                    {quote.line_items.map((line, index) => (
                      <li key={index}>
                        {line.quantity} × {lineName(line)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  (quote.product ?? "Not given")
                )}
              </dd>
              <dt className={termClass}>Garments</dt>
              <dd className="font-semibold">
                {ownItems
                  ? "Customer is bringing their own"
                  : quote.garment_source === "we-supply"
                    ? `We supply${quote.suggested_style ? `: ${quote.suggested_style}` : ""}`
                    : (quote.suggested_style ?? "Not asked yet")}
              </dd>
              <dt className={termClass}>Color</dt>
              <dd className="font-semibold">{quote.garment_color ?? "Not given"}</dd>
              <dt className={termClass}>Quantity</dt>
              <dd className="font-semibold">{quote.quantity ?? "Not given"}</dd>
              <dt className={termClass}>Sizes</dt>
              <dd className="font-semibold">{quote.size_breakdown ?? "Not given"}</dd>
              <dt className={termClass}>Decoration</dt>
              <dd className="font-semibold">{decorationLine(quote)}</dd>
              <dt className={termClass}>Artwork</dt>
              <dd className="font-semibold">{quote.artwork ?? "Not given"}</dd>
              <dt className={termClass}>Needed by</dt>
              <dd className="font-semibold">
                {calendarDay(quote.requested_date)}
                {quote.rush_percent ? <span className="font-medium text-notice"> · rush +{quote.rush_percent}%</span> : null}
              </dd>
              {quote.special_requirements ? (
                <>
                  <dt className={termClass}>Notes</dt>
                  <dd className="font-semibold">{quote.special_requirements}</dd>
                </>
              ) : null}
            </dl>
          </section>

          <section aria-labelledby="price-heading" className={`${cardClass} border-lime`}>
            <h2 id="price-heading" className="text-lg font-semibold">
              Price
            </h2>
            <p className="mt-2 text-slate">
              {quote.per_piece_low !== null
                ? `The customer saw a starting estimate of ${money(quote.per_piece_low)} to ${money(quote.per_piece_high)} each.`
                : ownItems
                  ? "The customer was not shown an estimate, because they are bringing their own items. Price the decoration only."
                  : "The customer was not shown an estimate."}
            </p>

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
                            defaultPrice: (jrPrice?.perPiece ?? quote.per_piece_low)?.toFixed(2) ?? "",
                            min: "0.01",
                          },
                        ]
                  }
                />
                <div className="mt-5 flex flex-wrap gap-3">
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
                <p className="mt-4 text-sm text-slate">
                  Sales tax is {Number((SALES_TAX_RATE * 100).toFixed(3))}% of the items and setup fee; shipping is not taxed. Untick it for a
                  customer who should not be charged tax.{" "}
                  {isCustomerEmailConfigured() && quote.customer_email
                    ? `Approving emails the quote to ${quote.customer_email}`
                    : "Approving creates a customer link for you to send, because the quote can't be emailed"}
                  {stripeOn ? ". The payment link is made at the same time and waits for you to send it." : ". Online payment is not set up yet."} No garments are
                  ordered.
                </p>
              </>
            ) : quote.status === "approved" || quote.status === "paid" ? (
              <>
                <p className="mt-4 text-xl font-semibold">
                  {money(quote.final_total)} final
                  <span className="block text-sm font-normal text-slate">
                    {quote.final_items !== null && quote.final_items.length > 0
                      ? quote.final_items.map((line) => `${line.quantity} × ${line.description} at ${money(line.perPiece)}`).join("; ")
                      : `${money(quote.final_per_piece)} each`}
                    , {money(quote.final_setup_fee)} setup,{" "}
                    {quote.sales_tax !== null
                      ? `${money((quote.other_charges ?? 0) - quote.sales_tax)} shipping, ${money(quote.sales_tax)} sales tax.`
                      : `${money(quote.other_charges ?? 0)} shipping and tax.`} Approved {quote.decided_at ? timestamp(quote.decided_at) : ""}.
                  </span>
                </p>
                <p className={`mt-4 font-semibold ${quote.status === "paid" ? "text-lime" : "text-notice"}`}>
                  {quote.status === "paid"
                    ? `Paid ${money(quote.amount_paid)}${quote.paid_at ? ` on ${timestamp(quote.paid_at)}` : ""}${quote.paid_note ? ` (${quote.paid_note})` : ""}.`
                    : "Not paid yet."}
                </p>
                {quote.status === "approved" && quote.public_token ? (
                  <div className="mt-4 rounded-xl border border-lime p-4">
                    <p className="text-sm font-semibold">Payment link</p>
                    {stripeOn ? (
                      <>
                        <p className="mt-1 text-sm break-all text-lime">{customerPayUrl(quote.public_token)}</p>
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
                  <div className="mt-4 rounded-xl border border-line p-4">
                    <p className="text-sm font-semibold">Invoice</p>
                    {invoice !== null ? (
                      <p className="mt-1 text-sm text-slate">
                        <Link href={`/admin/invoices/${invoice.id}`} className="font-semibold text-lime hover:underline">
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
                  <form action={markPaidAction} className="mt-4 rounded-xl border border-line p-4">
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
                <p className="mt-2 text-sm text-slate">
                  {quote.emailed_at ? `Quote emailed to ${quote.customer_email} on ${timestamp(quote.emailed_at)}.` : "Quote not emailed."}
                </p>
                {customerLink ? (
                  <p className="mt-4 text-sm text-slate">
                    Customer link:{" "}
                    <a href={customerLink} className="font-semibold break-all text-lime hover:underline">
                      {customerLink}
                    </a>
                  </p>
                ) : null}
                {quote.status === "approved" && quote.customer_email ? (
                  <form action={resendQuoteEmailAction} className="mt-4">
                    <input type="hidden" name="id" value={quote.id} />
                    <Button type="submit" size="md" variant="outline">
                      {quote.emailed_at ? "Send quote email again" : "Send quote email"}
                    </Button>
                  </form>
                ) : null}
              </>
            ) : quote.status === "rejected" ? (
              <p className="mt-4 text-slate">Rejected {quote.decided_at ? timestamp(quote.decided_at) : ""}.</p>
            ) : (
              <p className="mt-4 text-slate">The chat isn&apos;t finished, so there is nothing to approve yet.</p>
            )}
          </section>

          {user.role === "owner" ? (
            <section aria-labelledby="spend-heading" className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="spend-heading" className="text-lg font-semibold">
                  AI cost of this request
                </h2>
                <p className="text-lg font-semibold">{apiCost(spend.reduce((sum, line) => sum + line.cost, 0))}</p>
              </div>
              {spendCalls === 0 ? (
                <p className="mt-3 text-sm text-slate">Nothing recorded. This request is from before costs were tracked.</p>
              ) : (
                <dl className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
                  {spend
                    .filter((line) => line.calls > 0)
                    .map((line) => (
                      <div key={line.kind} className="contents">
                        <dt className={termClass}>
                          {line.kind === "chat" ? "Chat replies" : line.kind === "mockup" ? "Logo previews" : line.kind === "followup" ? "Follow-up messages" : "Reviews"} ({line.calls})
                          {line.unpriced > 0 ? `, ${line.unpriced} not priced` : ""}
                        </dt>
                        <dd className="text-right font-semibold">{apiCost(line.cost)}</dd>
                      </div>
                    ))}
                </dl>
              )}
              <p className="mt-3 text-sm text-slate">
                An estimate from OpenAI&apos;s reported usage. <Link href="/admin/spend" className="font-semibold text-lime hover:underline">All API spend</Link>
              </p>
            </section>
          ) : null}

          <section aria-labelledby="order-heading" className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="order-heading" className="text-lg font-semibold">
                Garment order
              </h2>
              <span className="inline-flex h-7 items-center rounded-full bg-raised px-3 text-xs font-semibold text-slate">
                {order ? "Draft, not sent" : ownItems ? "Not needed" : "No draft yet"}
              </span>
            </div>
            {order ? (
              <dl className="mt-4 grid grid-cols-[9rem_minmax(0,1fr)] gap-x-4 gap-y-2.5">
                <dt className={termClass}>Style</dt>
                <dd className="font-semibold">{order.style ?? "Not chosen"}</dd>
                <dt className={termClass}>Color</dt>
                <dd className="font-semibold">{order.color ?? "Not given"}</dd>
                <dt className={termClass}>Quantity</dt>
                <dd className="font-semibold">{order.quantity ?? "Not given"}</dd>
                <dt className={termClass}>Sizes</dt>
                <dd className="font-semibold">{order.size_breakdown ?? "Not given"}</dd>
              </dl>
            ) : null}
            <p className="mt-4 text-sm text-slate">
              {ownItems
                ? "The customer is bringing their own items, so there are no blanks to order."
                : "Blanks are ordered by hand. Check S&S stock and your cost in the Blanks tab."}
            </p>
          </section>

          <FilesSection ownerType="quote" ownerId={quote.id} files={attached} result={filesResult} />

          {quote.status === "paid" ? null : (
            <section aria-labelledby="delete-heading" className="rounded-2xl border border-line bg-charcoal p-6">
              <h2 id="delete-heading" className="text-lg font-semibold">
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
  );
}
