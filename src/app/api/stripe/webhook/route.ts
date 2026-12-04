import type { NextRequest } from "next/server";

import { forgetStripeEvent, recordStripeEvent } from "@/server/invoice-db";
import { refreshFromStripe } from "@/server/invoicing";
import { isStripeConfigured } from "@/server/stripe";
import { isValidWebhookSignature, isWebhookConfigured } from "@/server/stripe-invoices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HANDLED = new Set(["invoice.paid", "invoice.voided", "invoice.marked_uncollectible", "invoice.finalized"]);
const MAX_BODY_BYTES = 1_000_000;

/**
 * Stripe's events for invoices. This is the only thing that marks an invoice paid or void.
 *
 * The signature is checked against the raw body before anything in it is trusted. Each event id is
 * recorded, so a replay does nothing. The event only says which invoice to look at: its state is then
 * read from Stripe itself. Without STRIPE_WEBHOOK_SECRET this route refuses every call.
 */
export async function POST(request: NextRequest) {
  if (!isWebhookConfigured() || !isStripeConfigured()) return new Response("Webhook is not set up", { status: 503 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  if (!isValidWebhookSignature(rawBody, request.headers.get("stripe-signature"))) return new Response("Bad signature", { status: 400 });

  let event: { id?: unknown; type?: unknown; data?: { object?: { id?: unknown } } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response("Bad payload", { status: 400 });
  }
  const eventId = typeof event.id === "string" ? event.id : null;
  const type = typeof event.type === "string" ? event.type : null;
  const invoiceId = typeof event.data?.object?.id === "string" ? event.data.object.id : null;
  if (eventId === null || type === null) return new Response("Bad payload", { status: 400 });
  if (!HANDLED.has(type) || invoiceId === null || !/^in_[A-Za-z0-9_]+$/.test(invoiceId)) return Response.json({ received: true, handled: false });

  if (!(await recordStripeEvent(eventId, type))) return Response.json({ received: true, duplicate: true });
  try {
    await refreshFromStripe(invoiceId);
  } catch (error) {
    // Let Stripe deliver it again later.
    await forgetStripeEvent(eventId).catch(() => {});
    console.error("stripe webhook failed:", error instanceof Error ? error.message : "unknown error");
    return new Response("Try again", { status: 500 });
  }
  return Response.json({ received: true });
}
