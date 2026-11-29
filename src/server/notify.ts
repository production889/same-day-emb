import "server-only";

import type { QuoteRow } from "./db";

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

  const siteUrl = (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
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
    `Review and approve: ${siteUrl}/admin/quotes/${quote.id}`,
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
