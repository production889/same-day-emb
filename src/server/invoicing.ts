import "server-only";

import { canFinalize, formatCents, paidNote, totals } from "@/domain/invoice";

import { getQuote, markQuotePaidByOwner } from "./db";
import { isCustomerEmailConfigured, sendCustomerPaidInvoiceEmail } from "./notify";
import { customerInvoiceUrl, siteUrl } from "./site-url";
import { alertOwnerByText, hi, textCustomer, type TextResult } from "./texting";
import {
  applyStripeStatus,
  claimFinalize,
  deleteDraftInvoice,
  getInvoice,
  hideInvoice,
  invoiceLinkToken,
  markInvoiceOpen,
  markInvoiceSent,
  moveCustomerLink,
  saveStripeLinks,
  updateCustomer,
  setPaidNote,
  addInvoicePayment,
  listInvoicePayments,
  releaseFinalize,
  setStripeCustomer,
  setStripeDraft,
  toDraft,
  type InvoiceRow,
} from "./invoice-db";
import { isStripeConfigured } from "./stripe";
import {
  addStripeLines,
  stripeLines,
  contentHash,
  createStripeCustomer,
  createStripeDraft,
  deleteStripeDraft,
  finalizeStripeInvoice,
  getStripeInvoice,
  payStripeInvoiceOutOfBand,
  recordStripePartPayment,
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

export type FinalizeResult =
  | "ok"
  | "not-ready"
  | "busy"
  | "stripe-off"
  | "billing-off"
  | "stripe-failed"
  | "total-mismatch"
  | "quote-not-approved"
  | "original-paid"
  | "original-not-void";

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

  if (invoice.revises_id !== null) {
    // A revision replaces a finalized invoice, whose lines Stripe can't change. The original is voided
    // first, so the customer can never have two payable invoices for the same order. Stripe refuses to
    // void a paid invoice, so a customer who paid the original meanwhile stops the revision here.
    const ready = await voidOriginal(invoice.revises_id);
    if (ready !== "ok") {
      await releaseFinalize(id).catch(() => {});
      return ready;
    }
  }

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
    let attempt = invoice.stripe_attempt;
    let draft: StripeInvoice | null = null;
    if (stripeInvoiceId !== null) {
      // An earlier try left a Stripe invoice. If Stripe already finalized it, carry on with it (below).
      // If it is still a draft, its lines can't be trusted, so remove it and build a fresh one.
      const earlier = await getStripeInvoice(stripeInvoiceId).catch((error) => {
        if (error instanceof StripeInvoiceError && error.status === 404) return null;
        throw error;
      });
      if (earlier !== null && earlier.status !== "draft" && invoice.stripe_content_hash === hash) {
        draft = earlier;
      } else {
        if (earlier !== null && earlier.status === "draft") await deleteStripeDraft(stripeInvoiceId);
        await setStripeDraft(id, null, null);
        stripeInvoiceId = null;
        attempt += 1;
      }
    }
    if (draft === null) {
      // Keys name the attempt, so a retry after a thrown-away draft never gets Stripe's saved answer for it.
      const created = await createStripeDraft(invoice, stripeCustomerId, `${hash}-v2-${attempt}`);
      stripeInvoiceId = created.id;
      await setStripeDraft(id, stripeInvoiceId, hash);
      // Line keys name this Stripe draft, so each line is added to it once.
      await addStripeLines(invoice, stripeCustomerId, stripeInvoiceId, stripeInvoiceId);
      draft = await getStripeInvoice(stripeInvoiceId);
    }
    if (stripeInvoiceId === null) throw new Error("no Stripe invoice");

    // Stripe's own total must match ours before anything becomes payable.
    if (draft.totalCents !== expected) {
      console.error(
        `invoice total mismatch: ours ${expected}, Stripe total ${draft.totalCents}, subtotal ${draft.breakdown.subtotalCents}, discounts ${draft.breakdown.discountCents}, tax ${draft.breakdown.taxCents}, lines ${draft.breakdown.lineCount} (we sent ${stripeLines(invoice).length}), status ${draft.status}`,
      );
      if (draft.status === "draft") {
        await deleteStripeDraft(stripeInvoiceId).catch((error) => logFailure("could not delete a mismatched Stripe draft", error));
        await setStripeDraft(id, null, null);
      }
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
    await markInvoiceOpen(id, {
      id: finalized.id,
      url: finalized.hostedUrl,
      pdfUrl: finalized.pdfUrl,
      number: finalized.number,
      status: finalized.status,
      totalCents: finalized.totalCents,
    });
    // The link the customer already has now opens the revised invoice.
    if (invoice.revises_id !== null) await moveCustomerLink(invoice.revises_id, id).catch((error) => logFailure("could not move the customer's link", error));
    return "ok";
  } catch (error) {
    logFailure("invoice finalize failed", error);
    await releaseFinalize(id).catch(() => {});
    return "stripe-failed";
  }
}

/**
 * Makes sure the invoice a revision replaces is void in Stripe, voiding it if it is still open. Safe to
 * repeat: a retry after a failed finalize finds it already void and carries on.
 */
async function voidOriginal(originalId: string): Promise<"ok" | "original-paid" | "original-not-void" | "stripe-failed"> {
  const found = await getInvoice(originalId);
  if (found === null || found.stripe_invoice_id === null) return "original-not-void";
  try {
    // Ask Stripe first: a payment made a minute ago must stop the revision.
    await refreshFromStripe(found.stripe_invoice_id);
    let original = (await getInvoice(originalId)) ?? found;
    if (original.status === "paid") return "original-paid";
    if (original.status === "open") {
      try {
        await voidStripeInvoice(found.stripe_invoice_id);
      } catch (error) {
        logFailure("could not void the invoice being revised", error);
      }
      await refreshFromStripe(found.stripe_invoice_id);
      original = (await getInvoice(originalId)) ?? original;
    }
    if (original.status === "paid") return "original-paid";
    return original.status === "void" ? "ok" : "original-not-void";
  } catch (error) {
    logFailure("could not check the invoice being revised", error);
    return "stripe-failed";
  }
}

export type SendResult = "ok" | "not-open" | "no-email" | "email-taken" | "email-off" | "stripe-failed";

/**
 * Emails the invoice to the customer, at `email` if given (which also becomes the customer's address).
 * An unpaid invoice is sent by Stripe, with its pay button. A paid one gets a copy from us, with the
 * link to Stripe's page for it, where the customer can download the invoice and the receipt.
 */
export async function sendInvoice(id: string, email: string | null): Promise<SendResult> {
  let invoice = await getInvoice(id);
  if (invoice === null || (invoice.status !== "open" && invoice.status !== "paid") || invoice.stripe_invoice_id === null) return "not-open";
  const stripeInvoiceId = invoice.stripe_invoice_id;
  if (email !== null && email !== invoice.customer_email?.toLowerCase()) {
    if (invoice.customer_id === null) return "not-open";
    const saved = await updateCustomer(invoice.customer_id, {
      name: invoice.customer_name,
      company: invoice.customer_company,
      email,
      phone: invoice.customer_phone,
    });
    if (!saved) return "email-taken";
    invoice = (await getInvoice(id)) ?? invoice;
    if (invoice.stripe_customer_id !== null) {
      try {
        await updateStripeCustomer(invoice.stripe_customer_id, invoice);
      } catch (error) {
        logFailure("could not update the customer's email in Stripe", error);
        return "stripe-failed";
      }
    }
  }
  if (!invoice.customer_email) return "no-email";
  try {
    if (invoice.status === "open") {
      await sendStripeInvoice(stripeInvoiceId);
    } else {
      if (!isCustomerEmailConfigured()) return "email-off";
      if (invoice.stripe_url === null) await refreshLinks(stripeInvoiceId);
      const current = (await getInvoice(id)) ?? invoice;
      if (!(await sendCustomerPaidInvoiceEmail(current))) return "stripe-failed";
    }
    await markInvoiceSent(id);
    return "ok";
  } catch (error) {
    logFailure("invoice send failed", error);
    return "stripe-failed";
  }
}

/** Fetches the invoice's page, PDF and number from Stripe once, for invoices finalized before these were kept. */
async function refreshLinks(stripeInvoiceId: string): Promise<void> {
  const current = await getStripeInvoice(stripeInvoiceId);
  await saveStripeLinks(stripeInvoiceId, { url: current.hostedUrl, pdfUrl: current.pdfUrl, number: current.number });
}

/** Makes sure a finalized invoice has its PDF link for printing. Never throws. */
export async function ensureInvoiceLinks(invoice: InvoiceRow): Promise<InvoiceRow> {
  if (invoice.status === "draft" || invoice.stripe_invoice_id === null || invoice.stripe_pdf_url !== null || !isStripeConfigured()) return invoice;
  try {
    await refreshLinks(invoice.stripe_invoice_id);
    return (await getInvoice(invoice.id)) ?? invoice;
  } catch (error) {
    logFailure("could not fetch the invoice PDF link", error);
    return invoice;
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

export type RemoveResult = "deleted" | "hidden" | "voided-and-hidden" | "not-found" | "stripe-failed";

/**
 * The trash can on the Invoices list. A draft is deleted for good (with any unused Stripe draft). A
 * finalized invoice can't be deleted in Stripe, so it is hidden and kept: an unpaid one is voided in
 * Stripe first, so the customer can't pay it; a paid or void one is only hidden, and its payment stays
 * recorded in Stripe and here. Hidden invoices can be restored from their own page.
 */
export async function removeInvoice(id: string): Promise<RemoveResult> {
  let invoice = await getInvoice(id);
  if (invoice === null || invoice.deleted_at !== null) return "not-found";
  if (invoice.status === "draft") {
    if (invoice.stripe_invoice_id !== null) await deleteStripeDraft(invoice.stripe_invoice_id).catch(() => {});
    return (await deleteDraftInvoice(id)) ? "deleted" : "not-found";
  }
  let voided = false;
  if (invoice.status === "open") {
    // Stripe may know of a payment we haven't heard about yet; voidInvoice only voids if it is still open.
    if (invoice.stripe_invoice_id !== null) await refreshFromStripe(invoice.stripe_invoice_id).catch(() => {});
    invoice = (await getInvoice(id)) ?? invoice;
    if (invoice.status === "open") {
      if ((await voidInvoice(id)) !== "ok") return "stripe-failed";
      voided = true;
    }
  }
  if (!(await hideInvoice(id))) return "not-found";
  return voided ? "voided-and-hidden" : "hidden";
}

export type RecordPaymentResult = "ok" | "paid-in-full" | "not-open" | "amount" | "stripe-failed";

/**
 * Records a payment the customer made outside Stripe: cash at the counter, Zelle, tap to pay. It can be
 * the whole balance or part of it (a deposit). Stripe is told, and charges nothing: the whole balance as
 * paid outside Stripe, a part as a payment attached to the invoice. The invoice turns Paid only when
 * Stripe says so. `key` is made when the form is shown, so a second click records nothing more.
 */
export async function recordPayment(
  id: string,
  payment: { key: string; amountCents: number; method: string; note: string | null },
): Promise<RecordPaymentResult> {
  const first = await getInvoice(id);
  if (first === null || first.stripe_invoice_id === null) return "not-open";
  const stripeId = first.stripe_invoice_id;
  if ((await listInvoicePayments(id)).some((kept) => kept.id === payment.key)) return first.status === "paid" ? "paid-in-full" : "ok";
  if (first.status !== "open") return "not-open";
  // What is left, as Stripe has it now: a payment may have come in online since the page was opened.
  try {
    await refreshFromStripe(stripeId, true);
  } catch (error) {
    logFailure("invoice status check failed", error);
  }
  const invoice = await getInvoice(id);
  if (invoice === null || invoice.status !== "open") return "not-open";
  const paidBefore = invoice.amount_paid_cents ?? 0;
  const left = (invoice.total_cents ?? 0) - paidBefore;
  if (!Number.isInteger(payment.amountCents) || payment.amountCents <= 0 || payment.amountCents > left) return "amount";
  const label = [payment.method, payment.note].filter(Boolean).join(": ").slice(0, 160);
  try {
    if (payment.amountCents === left) await payStripeInvoiceOutOfBand(stripeId);
    else await recordStripePartPayment(stripeId, payment.amountCents, label, payment.key);
  } catch (error) {
    logFailure("recording a payment in Stripe failed", error);
  }
  try {
    await refreshFromStripe(stripeId, true);
  } catch (error) {
    logFailure("invoice status check failed", error);
  }
  const after = await getInvoice(id);
  const paidInFull = after?.status === "paid";
  if (!paidInFull && (after?.amount_paid_cents ?? 0) < paidBefore + payment.amountCents) return "stripe-failed";
  await addInvoicePayment({ id: payment.key, invoiceId: id, amountCents: payment.amountCents, method: payment.method, note: payment.note });
  if (paidInFull) {
    const payments = await listInvoicePayments(id);
    await setPaidNote(id, paidNote(payments.map((kept) => ({ amountCents: kept.amount_cents, method: kept.method, note: kept.note }))));
  }
  return paidInFull ? "paid-in-full" : "ok";
}

/** A paid invoice made from a quote also closes that quote, so its other payment link stops working. */
async function afterStatusChange(invoice: InvoiceRow, recordedByStaff: boolean): Promise<void> {
  if (invoice.status !== "paid") return;
  if (!recordedByStaff) {
    await alertOwnerByText(
      `Paid: ${invoice.customer_name ?? "A customer"} paid ${formatCents(invoice.amount_paid_cents ?? 0)} on invoice ${invoice.number}. ${siteUrl()}/admin/invoices/${invoice.id}`,
    );
  }
  if (invoice.quote_id === null) return;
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
export async function refreshFromStripe(stripeInvoiceId: string, recordedByStaff = false): Promise<void> {
  const current = await getStripeInvoice(stripeInvoiceId);
  const changed = await applyStripeStatus(stripeInvoiceId, { status: current.status, amountPaidCents: current.amountPaidCents, url: current.hostedUrl });
  await saveStripeLinks(stripeInvoiceId, { url: current.hostedUrl, pdfUrl: current.pdfUrl, number: current.number });
  if (changed !== null) await afterStatusChange(changed, recordedByStaff);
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

/** Texts the customer the link to their invoice: to pay it, or, once paid, to download it and the receipt. */
/**
 * An invoice that is finalized and not paid, with its pay link, for the payment reminder page. Asks
 * Stripe first, so a customer who just paid is not reminded. Null when there is nothing to remind about.
 */
export async function invoiceToRemind(id: string): Promise<InvoiceRow | null> {
  const found = await getInvoice(id);
  if (found === null) return null;
  let invoice = await syncInvoice(found);
  if (invoice.status !== "open" || invoice.stripe_invoice_id === null) return null;
  if (invoice.stripe_url === null) {
    await refreshLinks(invoice.stripe_invoice_id).catch((error) => logFailure("could not fetch the invoice link", error));
    invoice = (await getInvoice(id)) ?? invoice;
  }
  return invoice.stripe_url === null ? null : invoice;
}

/**
 * Texts the customer a reminder to pay an open invoice. The wording is what staff saw and could edit on
 * the reminder page. A new number typed there is saved to the customer, as with the invoice link.
 */
export async function sendPaymentReminder(id: string, phone: string | null, body: string): Promise<TextResult | "not-open"> {
  let invoice = await invoiceToRemind(id);
  if (invoice === null) return "not-open";
  if (phone !== null && invoice.customer_id !== null && phone !== invoice.customer_phone) {
    await updateCustomer(invoice.customer_id, { name: invoice.customer_name, company: invoice.customer_company, email: invoice.customer_email, phone });
    invoice = (await getInvoice(id)) ?? invoice;
  }
  return textCustomer({ phone: invoice.customer_phone, body, kind: "payment-reminder", invoiceId: invoice.id });
}

export async function textInvoiceLink(id: string, phone: string | null): Promise<TextResult | "not-open"> {
  let invoice = await getInvoice(id);
  if (invoice === null || (invoice.status !== "open" && invoice.status !== "paid") || invoice.stripe_invoice_id === null) return "not-open";
  const stripeInvoiceId = invoice.stripe_invoice_id;
  if (phone !== null && invoice.customer_id !== null && phone !== invoice.customer_phone) {
    await updateCustomer(invoice.customer_id, { name: invoice.customer_name, company: invoice.customer_company, email: invoice.customer_email, phone });
    invoice = (await getInvoice(id)) ?? invoice;
  }
  if (invoice.stripe_url === null) {
    await refreshLinks(stripeInvoiceId).catch((error) => logFailure("could not fetch the invoice link", error));
    invoice = (await getInvoice(id)) ?? invoice;
  }
  if (invoice.stripe_url === null) return "failed";
  // The customer's own invoice page: the invoice, its PDF and (while unpaid) the button to pay on Stripe.
  const token = await invoiceLinkToken(invoice.id);
  if (token === null) return "failed";
  const link = customerInvoiceUrl(token);
  const body =
    invoice.status === "paid"
      ? `${hi(invoice.customer_name)} here is a copy of your paid invoice from Same Day Embroidery: ${link}`
      : `${hi(invoice.customer_name)} here is your invoice from Same Day Embroidery for ${formatCents(invoice.total_cents ?? 0)}. You can view and pay it here: ${link}`;
  return textCustomer({ phone: invoice.customer_phone, body, kind: "invoice-link", invoiceId: invoice.id });
}
