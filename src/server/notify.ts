import "server-only";

import { orderRef, sizeText } from "@/domain/digitizing";
import { otherChargeLines } from "@/domain/quote-lines";

import type { QuoteRow } from "./db";
import type { DigitizerOrder, OfficeOrder } from "./digitizing-db";
import type { InvoiceRow } from "./invoice-db";
import { customerPayUrl, customerQuoteUrl, siteUrl } from "./site-url";

/**
 * Owner alert email, sent through Resend when a chat finishes and a quote is
 * waiting for approval. Needs RESEND_API_KEY, NOTIFY_EMAIL_TO and
 * NOTIFY_EMAIL_FROM (an address on a domain verified in Resend). SITE_URL sets
 * the link in the email. If any are missing the alert is skipped, not failed.
 */

const RESEND_URL = `${process.env.RESEND_BASE_URL ?? "https://api.resend.com"}/emails`;

function money(value: number | null): string {
  return value === null ? "?" : `$${value.toFixed(2)}`;
}

function oneLine(value: string | null, fallback: string): string {
  return (value ?? "").replace(/[\r\n]+/g, " ").trim() || fallback;
}

export function isOwnerEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_EMAIL_TO && process.env.NOTIFY_EMAIL_FROM);
}

/** Returns true when Resend accepted the email. */
export async function sendOwnerQuoteEmail(quote: QuoteRow): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_EMAIL_TO;
  const from = process.env.NOTIFY_EMAIL_FROM;
  if (!apiKey || !to || !from) return false;

  const job = `${quote.quantity ?? "?"} ${oneLine(quote.garment_color, "")} ${oneLine(quote.product, "items")}`.replace(/\s+/g, " ");
  const text = [
    `New quote waiting for your approval.`,
    ``,
    `Customer: ${oneLine(quote.customer_name, "No name")}`,
    `Contact: ${oneLine(quote.customer_email ?? quote.customer_phone, "None given")}`,
    `Job: ${job}`,
    `Decoration: ${oneLine(quote.decoration_method, "not chosen")}, ${oneLine(quote.placement, "placement not given")}`,
    `Needed by: ${oneLine(quote.requested_date, "not given")}`,
    `Estimate shown: ${money(quote.total_low)} to ${money(quote.total_high)}`,
    ``,
    `Review and approve: ${siteUrl()}/admin/quotes/${quote.id}`,
  ].join("\n");

  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject: `New quote: ${job} for ${oneLine(quote.customer_name, "a customer")}`, text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    // Status only: the response body can repeat request details.
    console.error("owner email failed: Resend returned status", response.status);
    return false;
  }
  return true;
}

/** Tells the owner a quote was paid through the site's Stripe checkout. Returns true when Resend accepted it. */
export async function sendOwnerPaidEmail(quote: QuoteRow): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_EMAIL_TO;
  const from = process.env.NOTIFY_EMAIL_FROM;
  if (!apiKey || !to || !from) return false;

  const name = oneLine(quote.customer_name, "A customer");
  const job = `${quote.quantity ?? "?"} ${oneLine(quote.garment_color, "")} ${oneLine(quote.product, "items")}`.replace(/\s+/g, " ");
  const address = [
    oneLine(quote.company_name, ""),
    [oneLine(quote.billing_line1, ""), oneLine(quote.billing_line2, "")].filter(Boolean).join(", "),
    [oneLine(quote.billing_city, ""), `${oneLine(quote.billing_state, "")} ${oneLine(quote.billing_zip, "")}`.trim()].filter(Boolean).join(", "),
  ].filter(Boolean);
  const text = [
    `${name} paid ${money(quote.amount_paid)} for their order.`,
    ``,
    `Customer: ${name}`,
    `Email: ${oneLine(quote.customer_email, "not given")}`,
    `Phone: ${oneLine(quote.customer_phone, "not given")}`,
    `Job: ${job}`,
    ...(address.length > 0 ? [``, `Billing details from Stripe:`, ...address] : []),
    ``,
    `Open the order: ${siteUrl()}/admin/quotes/${quote.id}`,
  ].join("\n");

  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject: `Paid: ${job} for ${name}`, text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error("paid email failed: Resend returned status", response.status);
    return false;
  }
  return true;
}

/** Tells the owner a new conversation review is ready. Returns true when Resend accepted the email. */
export async function sendOwnerReviewEmail(chatsReviewed: number, suggestionCount: number): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_EMAIL_TO;
  const from = process.env.NOTIFY_EMAIL_FROM;
  if (!apiKey || !to || !from) return false;

  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `Weekly chat review: ${suggestionCount} suggestion${suggestionCount === 1 ? "" : "s"} to look at`,
      text: [
        `This week's review of ${chatsReviewed} chat${chatsReviewed === 1 ? "" : "s"} is ready.`,
        `It has ${suggestionCount} suggestion${suggestionCount === 1 ? "" : "s"} for you to approve or dismiss. Nothing changes until you approve it.`,
        "",
        `Open the review: ${siteUrl()}/admin/review`,
      ].join("\n"),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error("review email failed: Resend returned status", response.status);
    return false;
  }
  return true;
}

export function isCustomerEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && (process.env.QUOTE_EMAIL_FROM || process.env.NOTIFY_EMAIL_FROM));
}

/**
 * Emails the approved quote to the customer, with a link to their quote page.
 * Sent from QUOTE_EMAIL_FROM (or NOTIFY_EMAIL_FROM); replies go to QUOTE_REPLY_TO (or NOTIFY_EMAIL_TO).
 * Returns true when Resend accepted the email.
 */
export async function sendCustomerQuoteEmail(quote: QuoteRow): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.QUOTE_EMAIL_FROM || process.env.NOTIFY_EMAIL_FROM;
  const replyTo = process.env.QUOTE_REPLY_TO || process.env.NOTIFY_EMAIL_TO;
  if (!apiKey || !from || !quote.customer_email || !quote.public_token) return false;

  const firstName = oneLine(quote.customer_name, "").split(" ")[0];
  const job = `${quote.quantity ?? ""} ${oneLine(quote.garment_color, "")} ${oneLine(quote.product, "items")}`.replace(/\s+/g, " ").trim();
  const lines = [
    firstName ? `Hi ${firstName},` : "Hi,",
    "",
    "Thanks for your request. Your quote from Same Day Embroidery is ready.",
    "",
    `Order: ${job}`,
    ...(quote.final_items !== null && quote.final_items.length > 0
      ? quote.final_items.map((line) => `${line.quantity} x ${oneLine(line.description, "items")}: ${money(line.perPiece)} each`)
      : [`Price each: ${money(quote.final_per_piece)}`]),
  ];
  if (quote.final_setup_fee) lines.push(`Setup fee: ${money(quote.final_setup_fee)}`);
  for (const charge of otherChargeLines(quote)) lines.push(`${charge.label}: ${money(charge.amount)}`);
  lines.push(
    `Total: ${money(quote.final_total)}`,
    "",
    `View your quote and preview: ${customerQuoteUrl(quote.public_token)}`,
    "",
    "Your secure payment link will follow in a separate email.",
    "",
    "Questions? Just reply to this email.",
    "",
    "Same Day Embroidery",
  );

  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [quote.customer_email],
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject: `Your quote from Same Day Embroidery: ${job}`,
      text: lines.join("\n"),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error("customer quote email failed: Resend returned status", response.status);
    return false;
  }
  return true;
}

/** Emails the customer their payment link. Sent only when the owner chooses to. Returns true when accepted. */
export async function sendCustomerPaymentLinkEmail(quote: QuoteRow): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.QUOTE_EMAIL_FROM || process.env.NOTIFY_EMAIL_FROM;
  const replyTo = process.env.QUOTE_REPLY_TO || process.env.NOTIFY_EMAIL_TO;
  if (!apiKey || !from || !quote.customer_email || !quote.public_token) return false;

  const firstName = oneLine(quote.customer_name, "").split(" ")[0];
  const job = `${quote.quantity ?? ""} ${oneLine(quote.garment_color, "")} ${oneLine(quote.product, "items")}`.replace(/\s+/g, " ").trim();
  const text = [
    firstName ? `Hi ${firstName},` : "Hi,",
    "",
    "Your order with Same Day Embroidery is ready for payment.",
    "",
    `Order: ${job}`,
    `Total: ${money(quote.final_total)}`,
    "",
    `Pay securely here: ${customerPayUrl(quote.public_token)}`,
    "",
    `View your quote and preview: ${customerQuoteUrl(quote.public_token)}`,
    "",
    "Questions? Just reply to this email.",
    "",
    "Same Day Embroidery",
  ].join("\n");

  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [quote.customer_email],
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject: `Your payment link from Same Day Embroidery: ${job}`,
      text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error("payment link email failed: Resend returned status", response.status);
    return false;
  }
  return true;
}

/**
 * Emails a customer a copy of an invoice they have paid, with the link to Stripe's page for it, where
 * they can download the invoice and receipt. Stripe's own invoice email is for collecting payment, so
 * a paid invoice gets this note instead. Returns true when Resend accepted the email.
 */
export async function sendCustomerPaidInvoiceEmail(invoice: InvoiceRow): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.QUOTE_EMAIL_FROM || process.env.NOTIFY_EMAIL_FROM;
  const replyTo = process.env.QUOTE_REPLY_TO || process.env.NOTIFY_EMAIL_TO;
  if (!apiKey || !from || !invoice.customer_email || invoice.status !== "paid") return false;

  const firstName = oneLine(invoice.customer_name, "").split(" ")[0];
  const number = oneLine(invoice.stripe_number, invoice.number);
  const lines = [
    firstName ? `Hi ${firstName},` : "Hi,",
    "",
    "Thank you for your order. Here is a copy of your paid invoice from Same Day Embroidery.",
    "",
    `Invoice: ${number}`,
    `Total paid: ${money((invoice.amount_paid_cents ?? invoice.total_cents ?? 0) / 100)}`,
  ];
  if (invoice.stripe_url) lines.push("", `View or download your invoice and receipt: ${invoice.stripe_url}`);
  else if (invoice.stripe_pdf_url) lines.push("", `Download your invoice: ${invoice.stripe_pdf_url}`);
  lines.push("", "Questions? Just reply to this email.", "", "Same Day Embroidery");

  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [invoice.customer_email],
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject: `Your paid invoice from Same Day Embroidery (${number})`,
      text: lines.join("\n"),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error("paid invoice email failed: Resend returned status", response.status);
    return false;
  }
  return true;
}

async function deliver(label: string, message: { from: string; to: string; replyTo?: string; subject: string; lines: string[] }): Promise<boolean> {
  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: message.from, to: [message.to], ...(message.replyTo ? { reply_to: message.replyTo } : {}), subject: message.subject, text: message.lines.join("\n") }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) console.error(`${label} email failed: Resend returned status`, response.status);
  return response.ok;
}

/**
 * Tells an outside digitizer about their order. Takes only what a digitizer may read, so no customer
 * contact, quote or price can end up in it. Returns true when Resend accepted the email.
 */
export async function sendDigitizerEmail(message: { to: string; name: string; order: DigitizerOrder; about: "sent" | "revision" | "note" | "cancelled"; note: string | null }): Promise<boolean> {
  const from = process.env.NOTIFY_EMAIL_FROM;
  if (!process.env.RESEND_API_KEY || !from) return false;
  const { order, about, note } = message;
  const title = oneLine(order.title, "Logo");
  const ref = orderRef(order.number);
  const opening = { sent: "There is a new logo for you to digitize.", revision: "The shop asked for changes to this design.", note: "The shop left a note on this order.", cancelled: "This order was cancelled. Please stop work on it." }[about];
  const subject = { sent: "New logo to digitize", revision: "Changes needed", note: "Note", cancelled: "Cancelled" }[about];
  const details = [
    ["Placement", order.placement],
    ["Garment", order.garment],
    ["Finished size", sizeText(order.widthIn, order.heightIn)],
    ["Due", order.due],
  ].flatMap(([label, value]) => (value ? [`${label}: ${oneLine(value, "")}`] : []));
  return deliver("digitizer", {
    from,
    to: message.to,
    replyTo: process.env.QUOTE_REPLY_TO || process.env.NOTIFY_EMAIL_TO,
    subject: `${subject}: ${title} (${ref})`,
    lines: [
      `Hi ${oneLine(message.name, "there").split(" ")[0]},`,
      "",
      opening,
      "",
      `${ref}: ${title}`,
      ...(about === "sent" ? details : []),
      ...(note ? ["", note] : []),
      // A cancelled order can't be opened any more.
      ...(about === "cancelled" ? [] : ["", `Open the order: ${siteUrl()}/admin/digitizing/${order.id}`]),
      "",
      "Same Day Embroidery",
    ],
  });
}

/** Tells the office a digitizer sent a design or a note. Returns true when Resend accepted the email. */
export async function sendOfficeDigitizingEmail(message: { order: OfficeOrder; about: "submitted" | "note"; note: string | null }): Promise<boolean> {
  const from = process.env.NOTIFY_EMAIL_FROM;
  const to = process.env.NOTIFY_EMAIL_TO;
  if (!process.env.RESEND_API_KEY || !from || !to) return false;
  const { order, about, note } = message;
  const title = oneLine(order.title, "Logo");
  const who = oneLine(order.digitizerName, "The digitizer");
  return deliver("digitizing", {
    from,
    to,
    subject: about === "submitted" ? `Design to review: ${title} (${orderRef(order.number)})` : `Digitizer note: ${title} (${orderRef(order.number)})`,
    lines: [
      about === "submitted" ? `${who} sent version ${order.version ?? 1} of ${title}. It needs your review.` : `${who} left a note on ${title}.`,
      ...(order.customer ? [``, `Customer: ${oneLine(order.customer, "")}`] : []),
      ...(note ? ["", note] : []),
      "",
      `Open the order: ${siteUrl()}/admin/digitizing/${order.id}`,
    ],
  });
}

/**
 * Sends someone in the shop their private link to choose a password. The link signs its holder in, so it
 * goes only to the address the owner gave. Returns true when Resend accepted the email.
 */
export async function sendStaffLinkEmail(message: { to: string; name: string; username: string; url: string }): Promise<boolean> {
  const from = process.env.NOTIFY_EMAIL_FROM;
  if (!process.env.RESEND_API_KEY || !from) return false;
  return deliver("staff link", {
    from,
    to: message.to,
    replyTo: process.env.QUOTE_REPLY_TO || process.env.NOTIFY_EMAIL_TO,
    subject: "Choose your password for Same Day Embroidery",
    lines: [
      `Hi ${oneLine(message.name, "there").split(" ")[0]},`,
      "",
      "Use this link to choose your password for the Same Day Embroidery back office:",
      message.url,
      "",
      `Your username is ${message.username}.`,
      "",
      "The link works once and stops working 7 days after it was made. Anyone with it can sign in as you, so don't forward this email.",
      "",
      "Same Day Embroidery",
    ],
  });
}
