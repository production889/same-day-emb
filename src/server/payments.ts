import "server-only";

import { getQuote, markQuotePaid, setStripeSession, type QuoteRow } from "./db";
import { createCheckoutSession, getCheckoutSession, isStripeConfigured } from "./stripe";

/**
 * Asks Stripe whether the quote's checkout was paid and records it if so.
 * Called whenever the quote is viewed, so a customer who pays and closes the
 * tab is still picked up. Returns the quote as it now stands.
 */
export async function syncPayment(quote: QuoteRow): Promise<QuoteRow> {
  if (quote.status !== "approved" || quote.stripe_session_id === null || !isStripeConfigured()) return quote;
  try {
    const session = await getCheckoutSession(quote.stripe_session_id);
    if (session.status === "complete" && session.paymentStatus === "paid") {
      await markQuotePaid(quote.id, (session.amountTotalCents ?? 0) / 100);
      return (await getQuote(quote.id)) ?? quote;
    }
  } catch (error) {
    console.error("payment check failed:", error instanceof Error ? error.message : "unknown error");
  }
  return quote;
}

/** Returns the Stripe page to send the customer to, reusing a checkout that is still open. */
export async function checkoutUrlFor(quote: QuoteRow): Promise<string | null> {
  if (quote.status !== "approved") return null;
  if (quote.stripe_session_id !== null) {
    const existing = await getCheckoutSession(quote.stripe_session_id);
    if (existing.status === "open" && existing.url) return existing.url;
    if (existing.status === "complete" && existing.paymentStatus === "paid") {
      await markQuotePaid(quote.id, (existing.amountTotalCents ?? 0) / 100);
      return null;
    }
  }
  const session = await createCheckoutSession(quote);
  await setStripeSession(quote.id, session.id);
  return session.url;
}
