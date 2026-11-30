"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getQuoteByToken } from "@/server/db";
import { checkoutUrlFor } from "@/server/payments";
import { LIMITS, isLimited } from "@/server/rate-limit";
import { isStripeConfigured } from "@/server/stripe";

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/** Sends the customer to Stripe's payment page for their approved quote. */
export async function payAction(formData: FormData): Promise<void> {
  const token = formData.get("token");
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) redirect("/");
  const page = `/q/${token}`;

  if (!isStripeConfigured() || (await isLimited(LIMITS.pay, await headers()))) redirect(`${page}?error=pay`);

  // redirect() works by throwing, so it stays outside the try block.
  let outcome: { found: boolean; url: string | null } | "failed";
  try {
    const quote = await getQuoteByToken(token);
    if (quote !== null && quote.status === "approved" && quote.payment_link_sent_at === null) {
      // Payment opens only after the owner has released the payment link.
      outcome = { found: true, url: page };
    } else {
      outcome = quote === null ? { found: false, url: null } : { found: true, url: await checkoutUrlFor(quote) };
    }
  } catch (error) {
    console.error("checkout failed:", error instanceof Error ? error.message : "unknown error");
    outcome = "failed";
  }

  if (outcome === "failed") redirect(`${page}?error=pay`);
  if (!outcome.found) redirect("/");
  // No URL means the quote is already paid: show the page, which will say so.
  redirect(outcome.url ?? page);
}
