import { NextResponse } from "next/server";

import { getQuoteByToken } from "@/server/db";
import { checkoutUrlFor } from "@/server/payments";
import { LIMITS, isLimited } from "@/server/rate-limit";
import { customerQuoteUrl, siteUrl } from "@/server/site-url";
import { isStripeConfigured } from "@/server/stripe";

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/**
 * The payment link the owner sends. It opens Stripe Checkout for the approved total, and works only
 * after the owner has released it. Anything else lands on the quote page, which explains where things stand.
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_PATTERN.test(token)) return NextResponse.redirect(siteUrl(), 303);
  const page = customerQuoteUrl(token);

  if (!isStripeConfigured() || (await isLimited(LIMITS.pay, request.headers))) {
    return NextResponse.redirect(`${page}?error=pay`, 303);
  }

  try {
    const quote = await getQuoteByToken(token);
    if (quote === null) return NextResponse.redirect(siteUrl(), 303);
    if (quote.status !== "approved" || quote.payment_link_sent_at === null) return NextResponse.redirect(page, 303);
    const url = await checkoutUrlFor(quote);
    return NextResponse.redirect(url ?? page, 303);
  } catch (error) {
    console.error("payment link failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.redirect(`${page}?error=pay`, 303);
  }
}
