"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { z } from "zod";

import { acceptQuote, getQuoteByToken } from "@/server/db";
import { isOwnerEmailConfigured, sendOwnerBillingEmail } from "@/server/notify";
import { checkoutUrlFor } from "@/server/payments";
import { LIMITS, isLimited } from "@/server/rate-limit";
import { isStripeConfigured } from "@/server/stripe";

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

const billingSchema = z.object({
  companyName: z.string().trim().max(120),
  line1: z.string().trim().min(3).max(120),
  line2: z.string().trim().max(120),
  city: z.string().trim().min(2).max(80),
  state: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/)
    .transform((value) => value.toUpperCase()),
  zip: z.string().trim().regex(/^\d{5}(-\d{4})?$/),
});

/** Emails the owner that billing details arrived. A failed send is logged and never blocks the customer. */
async function alertOwnerOfBilling(token: string, updated: boolean): Promise<void> {
  if (!isOwnerEmailConfigured()) return;
  try {
    const quote = await getQuoteByToken(token);
    if (quote !== null) await sendOwnerBillingEmail(quote, updated);
  } catch (error) {
    console.error("billing email failed:", error instanceof Error ? error.name : "unknown error");
  }
}

/** The customer approves the quote and gives the billing details we need before payment. */
export async function acceptQuoteAction(formData: FormData): Promise<void> {
  const token = formData.get("token");
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) redirect("/");
  const page = `/q/${token}`;

  if (await isLimited(LIMITS.pay, await headers())) redirect(`${page}?error=busy`);

  const text = (name: string) => (formData.get(name) ?? "").toString();
  const parsed = billingSchema.safeParse({
    companyName: text("companyName"),
    line1: text("line1"),
    line2: text("line2"),
    city: text("city"),
    state: text("state"),
    zip: text("zip"),
  });
  if (!parsed.success) redirect(`${page}?error=details`);

  const { companyName, line1, line2, city, state, zip } = parsed.data;
  const before = await getQuoteByToken(token);
  const saved = await acceptQuote(token, { companyName: companyName || null, line1, line2: line2 || null, city, state, zip });
  if (saved) await alertOwnerOfBilling(token, before?.customer_accepted_at != null);
  // Not saved means the quote is already paid or the link is no longer valid; the page explains which.
  redirect(saved ? `${page}?approved=1` : page);
}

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
    if (quote !== null && quote.status === "approved" && quote.customer_accepted_at === null) {
      // Payment opens only after the customer has approved the quote and given billing details.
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
