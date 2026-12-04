import "server-only";

import { getQuote, listQuotesAwaitingPayment, markQuotePaid, saveBillingFromPayment, setStripeSession, type QuoteRow } from "./db";
import { sendOwnerPaidEmail } from "./notify";
import { siteUrl } from "./site-url";
import { alertOwnerByText } from "./texting";
import { createCheckoutSession, getCheckoutSession, isStripeConfigured, type CheckoutSession } from "./stripe";

/** Records a paid checkout: status, billing details from Stripe's page, and one alert to the owner. */
async function recordPayment(quote: QuoteRow, session: CheckoutSession): Promise<void> {
  const first = await markQuotePaid(quote.id, (session.amountTotalCents ?? 0) / 100);
  if (!first) return;
  try {
    const { companyName, line1, line2, city, state, zip } = session.billing;
    await saveBillingFromPayment(quote.id, {
      ...(companyName ? { companyName } : {}),
      ...(line1 ? { line1 } : {}),
      ...(line2 ? { line2 } : {}),
      ...(city ? { city } : {}),
      ...(state ? { state } : {}),
      ...(zip ? { zip } : {}),
    });
    const paid = await getQuote(quote.id);
    if (paid !== null) {
      await sendOwnerPaidEmail(paid);
      await alertOwnerByText(`Paid: ${paid.customer_name ?? "A customer"} paid $${(paid.amount_paid ?? 0).toFixed(2)} for their quote. ${siteUrl()}/admin/quotes/${paid.id}`);
    }
  } catch (error) {
    // The payment is already recorded. A failed follow-up must not hide that from the customer.
    console.error("after-payment step failed:", error instanceof Error ? error.name : "unknown error");
  }
}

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
      await recordPayment(quote, session);
      return (await getQuote(quote.id)) ?? quote;
    }
  } catch (error) {
    console.error("payment check failed:", error instanceof Error ? error.message : "unknown error");
  }
  return quote;
}

/**
 * Checks the most recent unpaid checkouts, so the back office list is right without opening each quote.
 * Capped, because each check is one request to Stripe.
 */
export async function syncRecentPayments(limit = 8): Promise<void> {
  if (!isStripeConfigured()) return;
  try {
    const waiting = await listQuotesAwaitingPayment(limit);
    await Promise.all(waiting.map((quote) => syncPayment(quote)));
  } catch (error) {
    console.error("payment sweep failed:", error instanceof Error ? error.message : "unknown error");
  }
}

/** Returns the Stripe page to send the customer to, reusing a checkout that is still open. */
export async function checkoutUrlFor(quote: QuoteRow): Promise<string | null> {
  if (quote.status !== "approved") return null;
  if (quote.stripe_session_id !== null) {
    const existing = await getCheckoutSession(quote.stripe_session_id);
    if (existing.status === "open" && existing.url) return existing.url;
    if (existing.status === "complete" && existing.paymentStatus === "paid") {
      await recordPayment(quote, existing);
      return null;
    }
  }
  const session = await createCheckoutSession(quote);
  await setStripeSession(quote.id, session.id);
  return session.url;
}
