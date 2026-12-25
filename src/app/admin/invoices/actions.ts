"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { hasAddress, readAddress } from "@/domain/address";
import type { InvoiceItem } from "@/domain/invoice";
import { requireAdmin } from "@/server/auth";
import { addressFromForm } from "../address-fields";
import { getQuote } from "@/server/db";
import { runEmailIntake } from "@/server/email-intake";
import {
  createInvoiceFromQuote,
  createManualInvoice,
  deleteDraftInvoice,
  findOrCreateCustomer,
  getInvoice,
  markReviewed,
  saveDraft,
  updateCustomer,
  updateCustomerAddress,
} from "@/server/invoice-db";
import { PAID_OUTSIDE_METHODS, finalizeInvoice, recordPaymentOutsideStripe, sendInvoice, sendPaymentReminder, textInvoiceLink, voidInvoice } from "@/server/invoicing";
import { MAX_REMINDER_LENGTH } from "@/domain/payment-reminder";
import { dialable } from "@/domain/follow-up";
import { checkoutLineItems } from "@/server/stripe";
import { deleteStripeDraft } from "@/server/stripe-invoices";

import { formText, readDueDays, readFulfillment, readItems, readTax } from "./draft-form";

const uuid = z.uuid();

const text = formText;
const orNull = (value: string): string | null => (value === "" ? null : value);

/** Opens a new, empty draft. The id is made when the page renders, so a double click opens one draft. */
export async function createInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  await createManualInvoice(id.data);
  redirect(`/admin/invoices/${id.data}`);
}

/** Makes the unsent invoice draft for an approved quote, with the approved pricing copied as it is. */
export async function createInvoiceFromQuoteAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("quoteId"));
  if (!id.success) redirect("/admin");
  const quote = await getQuote(id.data);
  if (quote === null || quote.status !== "approved" || quote.final_total === null) redirect(`/admin/quotes/${id.data}?error=invoice-state`);

  const lines = checkoutLineItems(quote);
  const items: InvoiceItem[] = lines.map((line) => ({
    kind: line.kind,
    description: line.name,
    style: null,
    quantity: line.quantity,
    unitCents: line.unitCents,
    priceSource: "quote",
    fromEmail: false,
  }));
  // The copied lines must add up to the approved total to the cent, or no invoice is made.
  const sum = items.reduce((total, item) => total + (item.unitCents ?? 0) * item.quantity, 0);
  if (items.length === 0 || sum !== Math.round(quote.final_total * 100)) redirect(`/admin/quotes/${quote.id}?error=invoice-total`);

  const invoice = await createInvoiceFromQuote(quote, items);
  redirect(invoice === null ? `/admin/quotes/${quote.id}?error=invoice-state` : `/admin/invoices/${invoice.id}`);
}

/** Saves the draft. Nothing goes to Stripe or to the customer. */
export async function saveInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const invoice = await getInvoice(id.data);
  if (invoice === null) redirect("/admin/invoices");
  const back = `/admin/invoices/${invoice.id}`;
  if (invoice.status !== "draft") redirect(`${back}?error=not-draft`);

  // Customer: pick an existing one, or type the details.
  const email = text(formData, "customerEmail", 120).toLowerCase();
  if (email !== "" && !z.email().safeParse(email).success) redirect(`${back}?error=email`);
  const details = {
    name: orNull(text(formData, "customerName", 80)),
    company: orNull(text(formData, "customerCompany", 80)),
    email: orNull(email),
    phone: orNull(text(formData, "customerPhone", 30)),
  };
  const address = readAddress(addressFromForm(formData));
  if (address === "bad-state" || address === "bad-zip") redirect(`${back}?error=${address}`);
  const picked = uuid.safeParse(formData.get("customerId"));
  let customerId = invoice.customer_id;
  if (picked.success && picked.data !== invoice.customer_id) {
    // A customer picked from the list keeps their own details and address.
    customerId = picked.data;
  } else if (invoice.customer_id !== null && formData.get("customerId") !== "new") {
    if (!(await updateCustomer(invoice.customer_id, details))) redirect(`${back}?error=email-taken`);
    await updateCustomerAddress(invoice.customer_id, address);
  } else if (details.name !== null || details.email !== null) {
    customerId = await findOrCreateCustomer(details);
    if (hasAddress(address)) await updateCustomerAddress(customerId, address);
  }

  // An invoice made from a quote keeps the quote's pricing: its lines and tax cannot be edited here.
  const fromQuote = invoice.source === "quote";
  const typed = fromQuote ? { items: invoice.items, mistakes: [] } : readItems(formData);
  const tax = fromQuote ? { taxTreatment: invoice.tax_treatment, taxCents: invoice.tax_cents, mistakes: [] } : readTax(formData);
  if (typed.mistakes.length > 0 || tax.mistakes.length > 0) redirect(`${back}?error=item`);

  const saved = await saveDraft(invoice.id, {
    customerId,
    items: typed.items,
    fulfillment: readFulfillment(formData),
    deadline: orNull(text(formData, "deadline", 120)),
    decoration: orNull(text(formData, "decoration", 200)),
    notes: orNull(text(formData, "notes", 500)),
    taxTreatment: tax.taxTreatment,
    taxCents: tax.taxCents,
    dueDays: readDueDays(formData),
  });
  redirect(`${back}?${saved ? "notice=saved" : "error=not-draft"}`);
}

/** Staff confirm they checked an email draft against the email. Required before it can be finalized. */
export async function markReviewedAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  if (formData.get("confirm") !== "yes") redirect(`/admin/invoices/${id.data}?error=review-confirm`);
  const saved = await markReviewed(id.data);
  redirect(`/admin/invoices/${id.data}?${saved ? "notice=reviewed" : "error=not-draft"}`);
}

/** Finalizes the draft in Stripe and gets its payment link. Nothing is emailed. */
export async function finalizeInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const result = await finalizeInvoice(id.data);
  redirect(`/admin/invoices/${id.data}?${result === "ok" ? "notice=finalized" : `error=${result}`}`);
}

/** Emails the invoice to the customer, at the address typed on the page. */
export async function sendInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const typed = text(formData, "email", 120).toLowerCase();
  if (typed !== "" && !z.email().safeParse(typed).success) redirect(`/admin/invoices/${id.data}?error=email`);
  const result = await sendInvoice(id.data, typed === "" ? null : typed);
  redirect(`/admin/invoices/${id.data}?${result === "ok" ? "notice=sent" : `error=${result}`}`);
}

/** Texts the customer the link to the invoice, at the number typed on the page. */
export async function textInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const typed = text(formData, "phone", 30);
  const phone = typed === "" ? null : dialable(typed);
  if (typed !== "" && phone === null) redirect(`/admin/invoices/${id.data}?text=no-phone`);
  const result = await textInvoiceLink(id.data, phone);
  redirect(`/admin/invoices/${id.data}?${result === "not-open" ? "error=not-open" : `text=${result}`}`);
}

/** Texts the customer a reminder to pay an open invoice, in the words shown (and maybe edited) on the page. */
export async function textReminderAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const back = `/admin/invoices/${id.data}/remind`;
  const typed = text(formData, "phone", 30);
  const phone = typed === "" ? null : dialable(typed);
  if (typed !== "" && phone === null) redirect(`${back}?text=no-phone`);
  const body = text(formData, "body", MAX_REMINDER_LENGTH + 1);
  if (body === "" || body.length > MAX_REMINDER_LENGTH) redirect(`${back}?text=bad-body`);
  const result = await sendPaymentReminder(id.data, phone, body);
  if (result === "not-open") redirect(`/admin/invoices/${id.data}?error=not-open`);
  if (result === "sent") redirect("/admin/invoices?notice=reminder-sent");
  redirect(`${back}?text=${result}`);
}

/** Records a payment taken outside Stripe (cash, check, Zelle, a card run on another machine). */
export async function recordPaymentAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const back = `/admin/invoices/${id.data}`;
  const method = PAID_OUTSIDE_METHODS.find((option) => option === formData.get("method"));
  if (!method) redirect(`${back}?error=pay-method`);
  if (formData.get("confirm") !== "yes") redirect(`${back}?error=pay-confirm`);
  const result = await recordPaymentOutsideStripe(id.data, method, text(formData, "note", 120).replace(/\s+/g, " "));
  redirect(`${back}?${result === "ok" ? "notice=payment-recorded" : `error=${result}`}`);
}

export async function voidInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  if (formData.get("confirm") !== "yes") redirect(`/admin/invoices/${id.data}?error=void-confirm`);
  const result = await voidInvoice(id.data);
  redirect(`/admin/invoices/${id.data}?${result === "ok" ? "notice=voided" : `error=${result}`}`);
}

export async function deleteInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  if (formData.get("confirm") !== "yes") redirect(`/admin/invoices/${id.data}?error=delete-confirm`);
  const invoice = await getInvoice(id.data);
  if (invoice?.status === "draft" && invoice.stripe_invoice_id !== null) {
    // A finalize attempt that failed can leave an unused draft in Stripe. Remove it with ours.
    await deleteStripeDraft(invoice.stripe_invoice_id).catch(() => {});
  }
  const deleted = await deleteDraftInvoice(id.data);
  redirect(deleted ? "/admin/invoices?notice=deleted" : `/admin/invoices/${id.data}?error=not-draft`);
}

/** Checks the mailbox now instead of waiting for the schedule. */
export async function checkEmailAction(): Promise<void> {
  await requireAdmin();
  let outcome = "intake-off";
  try {
    const result = await runEmailIntake();
    if (result !== null) outcome = "intake-done";
  } catch {
    outcome = "intake-failed";
  }
  redirect(`/admin/invoices?notice=${outcome}`);
}
