import { NextResponse } from "next/server";
import { z } from "zod";

import { getQuote } from "@/server/db";
import { syncPayment } from "@/server/payments";
import { LIMITS, isLimited } from "@/server/rate-limit";
import { customerPayUrl, customerQuoteUrl } from "@/server/site-url";
import { isStripeConfigured } from "@/server/stripe";

/**
 * Lets the chat that created a request see how it is going, so the payment link can appear in the chat.
 * The conversation id is a random value only that visitor's browser holds. Nothing here states a price.
 */
export async function GET(request: Request) {
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("conversationId"));
  if (!id.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  if (await isLimited(LIMITS.quoteStatus, request.headers)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  try {
    const found = await getQuote(id.data);
    if (found === null) return NextResponse.json({ stage: "unknown", quoteUrl: null, payUrl: null });
    const quote = await syncPayment(found);
    const decided = quote.public_token !== null && (quote.status === "approved" || quote.status === "paid");
    const canPay = quote.status === "approved" && quote.payment_link_sent_at !== null && quote.public_token !== null && isStripeConfigured();
    return NextResponse.json({
      stage: quote.status === "paid" ? "paid" : canPay ? "ready-to-pay" : quote.status === "approved" ? "approved" : "reviewing",
      quoteUrl: decided && quote.public_token ? customerQuoteUrl(quote.public_token) : null,
      payUrl: canPay && quote.public_token ? customerPayUrl(quote.public_token) : null,
    });
  } catch (error) {
    console.error("status check failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }
}
