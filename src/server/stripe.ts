import "server-only";

import { approvedLines, otherChargeLines } from "@/domain/quote-lines";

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
  /** What the customer typed on Stripe's page. Present once they have paid. */
  billing: { companyName: string | null; line1: string | null; line2: string | null; city: string | null; state: string | null; zip: string | null };
}

interface StripeSessionResponse {
  id?: string;
  url?: string | null;
  status?: CheckoutSession["status"];
  payment_status?: CheckoutSession["paymentStatus"];
  amount_total?: number | null;
  customer_details?: {
    address?: { line1?: string | null; line2?: string | null; city?: string | null; state?: string | null; postal_code?: string | null } | null;
  } | null;
  custom_fields?: Array<{ key?: string; text?: { value?: string | null } | null }> | null;
}

const short = (value: string | null | undefined): string | null => {
  const text = (value ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  return text === "" ? null : text;
};

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

/** Thrown when Stripe answers with an error status, so a caller can react to the status. */
class StripeStatusError extends Error {
  constructor(readonly status: number) {
    super(`Stripe request failed with status ${status}`);
  }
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
    throw new StripeStatusError(response.status);
  }
  const data = (await response.json()) as StripeSessionResponse;
  if (!data.id) throw new Error("Stripe response had no session id");
  return {
    id: data.id,
    url: data.url ?? null,
    status: data.status ?? null,
    paymentStatus: data.payment_status ?? null,
    amountTotalCents: data.amount_total ?? null,
    billing: {
      companyName: short(data.custom_fields?.find((field) => field.key === "company")?.text?.value),
      line1: short(data.customer_details?.address?.line1),
      line2: short(data.customer_details?.address?.line2),
      city: short(data.customer_details?.address?.city),
      state: short(data.customer_details?.address?.state),
      zip: short(data.customer_details?.address?.postal_code),
    },
  };
}

/** The line items that add up to the approved total. */
export function checkoutLineItems(quote: QuoteRow): Array<{ kind: "item" | "setup" | "shipping"; name: string; unitCents: number; quantity: number }> {
  const items: Array<{ kind: "item" | "setup" | "shipping"; name: string; unitCents: number; quantity: number }> = [];
  if (quote.final_items !== null && quote.final_items.length > 0) {
    // A quote with several items: one line each, as the owner approved them.
    for (const line of approvedLines(quote)) items.push({ kind: "item", name: line.description.slice(0, 120), unitCents: toCents(line.perPiece), quantity: line.quantity });
  } else if (quote.final_per_piece !== null && quote.quantity !== null && quote.quantity > 0) {
    const method = quote.decoration_method === "embroidery" ? "embroidered" : quote.decoration_method === "dtf" ? "printed" : "decorated";
    const garment = [quote.garment_color, quote.product].filter(Boolean).join(" ") || "custom apparel";
    items.push({ kind: "item", name: `Custom ${method} ${garment}`.slice(0, 120), unitCents: toCents(quote.final_per_piece), quantity: quote.quantity });
  }
  if (quote.final_setup_fee) items.push({ kind: "setup", name: "Setup fee", unitCents: toCents(quote.final_setup_fee), quantity: 1 });
  for (const charge of otherChargeLines(quote)) items.push({ kind: "shipping", name: charge.label, unitCents: toCents(charge.amount), quantity: 1 });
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
  // Stripe's page asks for the billing address and, optionally, a company name, so the customer has
  // nothing to fill in on this site before paying.
  const withDetails = new URLSearchParams(body);
  withDetails.set("billing_address_collection", "required");
  withDetails.set("custom_fields[0][key]", "company");
  withDetails.set("custom_fields[0][label][type]", "custom");
  withDetails.set("custom_fields[0][label][custom]", "Company name");
  withDetails.set("custom_fields[0][type]", "text");
  withDetails.set("custom_fields[0][optional]", "true");
  try {
    return await stripeRequest(sessionsUrl(), withDetails);
  } catch (error) {
    // If Stripe rejects the extra fields, taking the payment matters more than collecting them.
    if (error instanceof StripeStatusError && error.status === 400) {
      console.error("checkout with billing fields was rejected; retrying without them");
      return stripeRequest(sessionsUrl(), body);
    }
    throw error;
  }
}

export async function getCheckoutSession(sessionId: string): Promise<CheckoutSession> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) throw new Error("Invalid Stripe session id");
  return stripeRequest(`${sessionsUrl()}/${sessionId}`);
}

// STRIPE_BASE_URL exists for tests only.
function sessionsUrl(): string {
  return `${process.env.STRIPE_BASE_URL ?? "https://api.stripe.com"}/v1/checkout/sessions`;
}
