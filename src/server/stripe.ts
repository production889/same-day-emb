import "server-only";

import type { QuoteRow } from "./db";
import { customerQuoteUrl } from "./site-url";

/**
 * Stripe Checkout through the REST API (STRIPE_SECRET_KEY). The customer pays
 * on Stripe's hosted page, so no card details touch this site. Payment is
 * confirmed by asking Stripe for the session's status, not by trusting the
 * browser's return to the site.
 */

const TIMEOUT_MS = 15_000;

export interface CheckoutSession {
  id: string;
  url: string | null;
  /** "open" until paid or expired. */
  status: "open" | "complete" | "expired" | null;
  paymentStatus: "paid" | "unpaid" | "no_payment_required" | null;
  amountTotalCents: number | null;
}

interface StripeSessionResponse {
  id?: string;
  url?: string | null;
  status?: CheckoutSession["status"];
  payment_status?: CheckoutSession["paymentStatus"];
  amount_total?: number | null;
}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

async function stripeRequest(url: string, body?: URLSearchParams): Promise<CheckoutSession> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");

  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    // Status only: Stripe's error body can repeat request details.
    throw new Error(`Stripe request failed with status ${response.status}`);
  }
  const data = (await response.json()) as StripeSessionResponse;
  if (!data.id) throw new Error("Stripe response had no session id");
  return {
    id: data.id,
    url: data.url ?? null,
    status: data.status ?? null,
    paymentStatus: data.payment_status ?? null,
    amountTotalCents: data.amount_total ?? null,
  };
}

/** The line items that add up to the approved total. */
export function checkoutLineItems(quote: QuoteRow): Array<{ name: string; unitCents: number; quantity: number }> {
  const items: Array<{ name: string; unitCents: number; quantity: number }> = [];
  if (quote.final_per_piece !== null && quote.quantity !== null && quote.quantity > 0) {
    const method = quote.decoration_method === "embroidery" ? "embroidered" : quote.decoration_method === "dtf" ? "printed" : "decorated";
    const garment = [quote.garment_color, quote.product].filter(Boolean).join(" ") || "custom apparel";
    items.push({ name: `Custom ${method} ${garment}`.slice(0, 120), unitCents: toCents(quote.final_per_piece), quantity: quote.quantity });
  }
  if (quote.final_setup_fee) items.push({ name: "Setup fee", unitCents: toCents(quote.final_setup_fee), quantity: 1 });
  if (quote.other_charges) items.push({ name: "Shipping, tax and other charges", unitCents: toCents(quote.other_charges), quantity: 1 });
  return items;
}

export async function createCheckoutSession(quote: QuoteRow): Promise<CheckoutSession> {
  if (quote.public_token === null) throw new Error("Quote has no customer link");
  const items = checkoutLineItems(quote);
  if (items.length === 0 || items.some((item) => item.unitCents <= 0)) throw new Error("Quote has nothing to charge");

  const page = customerQuoteUrl(quote.public_token);
  const body = new URLSearchParams({
    mode: "payment",
    success_url: `${page}?paid=1`,
    cancel_url: page,
    client_reference_id: quote.id,
    "metadata[quote_id]": quote.id,
  });
  if (quote.customer_email) body.set("customer_email", quote.customer_email);
  items.forEach((item, index) => {
    body.set(`line_items[${index}][quantity]`, String(item.quantity));
    body.set(`line_items[${index}][price_data][currency]`, "usd");
    body.set(`line_items[${index}][price_data][unit_amount]`, String(item.unitCents));
    body.set(`line_items[${index}][price_data][product_data][name]`, item.name);
  });
  return stripeRequest(sessionsUrl(), body);
}

export async function getCheckoutSession(sessionId: string): Promise<CheckoutSession> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) throw new Error("Invalid Stripe session id");
  return stripeRequest(`${sessionsUrl()}/${sessionId}`);
}

// STRIPE_BASE_URL exists for tests only.
function sessionsUrl(): string {
  return `${process.env.STRIPE_BASE_URL ?? "https://api.stripe.com"}/v1/checkout/sessions`;
}
