import "server-only";

import { canFinalize, totals } from "@/domain/invoice";

import { getQuote, markQuotePaidByOwner } from "./db";
import {
  applyStripeStatus,
  claimFinalize,
  getInvoice,
  markInvoiceOpen,
  markInvoiceSent,
  setPaidNote,
  releaseFinalize,
  setStripeCustomer,
  setStripeDraft,
  toDraft,
  type InvoiceRow,
} from "./invoice-db";
import { isStripeConfigured } from "./stripe";
import {
  addStripeLines,
  contentHash,
  createStripeCustomer,
  createStripeDraft,
  deleteStripeDraft,
  finalizeStripeInvoice,
  getStripeInvoice,
  payStripeInvoiceOutOfBand,
  sendStripeInvoice,
  StripeInvoiceError,
  updateStripeCustomer,
  voidStripeInvoice,
  type StripeInvoice,
} from "./stripe-invoices";

/**
 * What staff can do to an invoice, and what Stripe can.
 *
 * Staff: save a draft (no Stripe involved), finalize it (Stripe makes the invoice and its payment
 * page; nothing is emailed), send it (Stripe emails it), void it.
 * Stripe: say that an invoice was paid or voided. Nothing else marks an invoice paid.
 */

const logFailure = (what: string, error: unknown) => console.error(`${what}:`, error instanceof Error ? error.message : "unknown error");

export type FinalizeResult = "ok" | "not-ready" | "busy" | "stripe-off" | "billing-off" | "stripe-failed" | "total-mismatch" | "quote-not-approved";

/**
 * The owner's switch for billing. Until INVOICING_ENABLED is "true", staff can draft invoices but
 * nothing can be finalized, so shipping this code does not by itself make anything payable.
 */
export function isBillingOn(): boolean {
  return process.env.INVOICING_ENABLED === "true";
}

/** True when the Stripe key is a test-mode key, where no real money moves. */
export function isStripeTestMode(): boolean {
  return /^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "");
}

export async function finalizeInvoice(id: string): Promise<FinalizeResult> {
  const invoice = await getInvoice(id);
  if (invoice === null || !canFinalize(toDraft(invoice))) return "not-ready";
  if (invoice.quote_id !== null) {
    // An invoice made from a quote is only payable while that quote is approved and unpaid.
    const quote = await getQuote(invoice.quote_id);
    if (quote === null || quote.status !== "approved") return "quote-not-approved";
  }
  if (!isStripeConfigured()) return "stripe-off";
  if (!isBillingOn()) return "billing-off";
  const expected = totals(toDraft(invoice)).totalCents;
  if (expected === null || invoice.customer_id === null) return "not-ready";
  if (!(await claimFinalize(id))) return "busy";

  try {
    let stripeCustomerId = invoice.stripe_customer_id;
    if (stripeCustomerId === null) {
      stripeCustomerId = await createStripeCustomer(invoice);
      await setStripeCustomer(invoice.customer_id, stripeCustomerId);
    } else {
      try {
        await updateStripeCustomer(stripeCustomerId, invoice);
      } catch (error) {
        // The customer was removed in Stripe. Make a new one instead of failing forever.
        if (!(error instanceof StripeInvoiceError) || error.status !== 404) throw error;
        stripeCustomerId = await createStripeCustomer(invoice);
        await setStripeCustomer(invoice.customer_id, stripeCustomerId);
      }
    }

    const hash = contentHash(invoice);
    let stripeInvoiceId = invoice.stripe_invoice_id;
    if (stripeInvoiceId !== null && invoice.stripe_content_hash !== hash) {
      // An earlier attempt left a Stripe draft for different contents. Remove it and start again.
      await deleteStripeDraft(stripeInvoiceId).catch((error) => logFailure("could not delete a stale Stripe draft", error));
      await setStripeDraft(id, null, null);
      stripeInvoiceId = null;
    }
    if (stripeInvoiceId === null) {
      stripeInvoiceId = (await createStripeDraft(invoice, stripeCustomerId, hash)).id;
      await setStripeDraft(id, stripeInvoiceId, hash);
    }
    await addStripeLines(invoice, stripeCustomerId, stripeInvoiceId, hash);

    // Stripe's own total must match ours before anything becomes payable.
    const draft = await getStripeInvoice(stripeInvoiceId);
    if (draft.status === "draft" && draft.totalCents !== expected) {
      await deleteStripeDraft(stripeInvoiceId).catch((error) => logFailure("could not delete a mismatched Stripe draft", error));
      await setStripeDraft(id, null, null);
      await releaseFinalize(id);
      return "total-mismatch";
    }

    let finalized: StripeInvoice;
    try {
      finalized = draft.status === "draft" ? await finalizeStripeInvoice(stripeInvoiceId) : draft;
    } catch (error) {
      // The call may have gone through even though the answer was lost. Ask Stripe where it stands.
      finalized = await getStripeInvoice(stripeInvoiceId);
      if (finalized.status === "draft") throw error;
    }
    await markInvoiceOpen(id, { id: finalized.id, url: finalized.hostedUrl, status: finalized.status, totalCents: finalized.totalCents });
    return "ok";
  } catch (error) {
    logFailure("invoice finalize failed", error);
    await releaseFinalize(id).catch(() => {});
    return "stripe-failed";
  }
}

/** Asks Stripe to email a finalized invoice to the customer. */
export async function sendInvoice(id: string): Promise<"ok" | "not-open" | "no-email" | "stripe-failed"> {
  const invoice = await getInvoice(id);
  if (invoice === null || invoice.status !== "open" || invoice.stripe_invoice_id === null) return "not-open";
  if (!invoice.customer_email) return "no-email";
  try {
    await sendStripeInvoice(invoice.stripe_invoice_id);
    await markInvoiceSent(id);
    return "ok";
  } catch (error) {
    logFailure("invoice send failed", error);
    return "stripe-failed";
  }
}

/** Voids an open invoice in Stripe. Our record changes when Stripe confirms it. */
export async function voidInvoice(id: string): Promise<"ok" | "not-open" | "stripe-failed"> {
  const invoice = await getInvoice(id);
  if (invoice === null || invoice.status !== "open" || invoice.stripe_invoice_id === null) return "not-open";
  try {
    await voidStripeInvoice(invoice.stripe_invoice_id);
  } catch (error) {
    logFailure("invoice void failed", error);
  }
  await refreshFromStripe(invoice.stripe_invoice_id);
  return (await getInvoice(id))?.status === "void" ? "ok" : "stripe-failed";
}

export const PAID_OUTSIDE_METHODS = ["Cash", "Card in the shop", "Zelle", "Check", "Other"] as const;

/**
 * Records a payment the customer made outside Stripe, such as cash at the counter. Stripe is told the
 * invoice was paid outside Stripe (no charge is made), and the invoice turns Paid only once Stripe
 * says so, the same as any other payment.
 */
export async function recordPaymentOutsideStripe(id: string, method: string, note: string): Promise<"ok" | "not-open" | "stripe-failed"> {
  const invoice = await getInvoice(id);
  if (invoice === null || invoice.status !== "open" || invoice.stripe_invoice_id === null) return "not-open";
  try {
    await payStripeInvoiceOutOfBand(invoice.stripe_invoice_id);
  } catch (error) {
    logFailure("recording a payment outside Stripe failed", error);
  }
  try {
    await refreshFromStripe(invoice.stripe_invoice_id);
  } catch (error) {
    logFailure("invoice status check failed", error);
  }
  if ((await getInvoice(id))?.status !== "paid") return "stripe-failed";
  await setPaidNote(id, [method, note].filter(Boolean).join(": ").slice(0, 160));
  return "ok";
}

/** A paid invoice made from a quote also closes that quote, so its other payment link stops working. */
async function afterStatusChange(invoice: InvoiceRow): Promise<void> {
  if (invoice.status !== "paid" || invoice.quote_id === null) return;
  try {
    await markQuotePaidByOwner(invoice.quote_id, (invoice.amount_paid_cents ?? 0) / 100, `Stripe invoice ${invoice.stripe_invoice_id}`);
  } catch (error) {
    logFailure("could not mark the quote paid", error);
  }
}

/**
 * Reads an invoice's current state from Stripe and records it. Used by the webhook and whenever an
 * open invoice is viewed. Asking Stripe directly means an old or out-of-order event cannot mislead us.
 */
export async function refreshFromStripe(stripeInvoiceId: string): Promise<void> {
  const current = await getStripeInvoice(stripeInvoiceId);
  const changed = await applyStripeStatus(stripeInvoiceId, { status: current.status, amountPaidCents: current.amountPaidCents, url: current.hostedUrl });
  if (changed !== null) await afterStatusChange(changed);
}

/** Brings an open invoice up to date when staff look at it. Never throws. */
export async function syncInvoice(invoice: InvoiceRow): Promise<InvoiceRow> {
  if (invoice.status !== "open" || invoice.stripe_invoice_id === null || !isStripeConfigured()) return invoice;
  try {
    await refreshFromStripe(invoice.stripe_invoice_id);
    return (await getInvoice(invoice.id)) ?? invoice;
  } catch (error) {
    logFailure("invoice status check failed", error);
    return invoice;
  }
}
