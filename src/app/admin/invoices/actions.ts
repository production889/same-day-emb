"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { hasAddress, readAddress } from "@/domain/address";
import { SALES_TAX_RATE } from "@/config/pricing";
import { DEFAULT_DUE_DAYS, PAYMENT_METHODS, PAYMENT_TERMS, isShirtColor, parseDollars, salesTaxCents, type InvoiceItem, type ItemKind } from "@/domain/invoice";
import { requireAdmin } from "@/server/auth";
import { addressFromForm } from "../address-fields";
import { LIST_VIEW_COOKIES, isListGroup, isStatusFilter } from "./list-view";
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
  saveInvoiceDetails,
  restoreInvoice,
  startRevision,
  updateCustomer,
  updateCustomerAddress,
} from "@/server/invoice-db";
import {
  finalizeInvoice,
  recordPayment,
  setAsidePayment,
  type RecordPaymentResult,
  removeInvoice,
  sendInvoice,
  sendPaymentReminder,
  textInvoiceLink,
  voidInvoice,
} from "@/server/invoicing";
import { MAX_REMINDER_LENGTH } from "@/domain/payment-reminder";
import { dialable } from "@/domain/follow-up";
import { checkoutLineItems } from "@/server/stripe";
import { deleteStripeDraft } from "@/server/stripe-invoices";

const uuid = z.uuid();
const MAX_ITEM_ROWS = 40;

const text = (formData: FormData, name: string, max: number): string =>
  (formData.get(name) ?? "").toString().replace(/\r/g, "").trim().slice(0, max);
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

function readItems(formData: FormData): InvoiceItem[] | "bad-item" {
  const items: InvoiceItem[] = [];
  for (let index = 0; index < MAX_ITEM_ROWS; index += 1) {
    if (!formData.has(`desc_${index}`)) break;
    const description = text(formData, `desc_${index}`, 120).replace(/\s+/g, " ");
    const quantityText = text(formData, `qty_${index}`, 8);
    const priceText = text(formData, `price_${index}`, 14);
    if (description === "" && quantityText === "" && priceText === "") continue;
    const quantity = /^\d{1,6}$/.test(quantityText) ? Number(quantityText) : 0;
    const unitCents = priceText === "" ? null : parseDollars(priceText);
    if (description === "" || (priceText !== "" && unitCents === null)) return "bad-item";
    items.push({
      kind: "item",
      description,
      style: orNull(text(formData, `style_${index}`, 80).replace(/\s+/g, " ")),
      quantity,
      unitCents,
      priceSource: unitCents === null ? null : "staff",
      fromEmail: formData.get(`from_${index}`) === "email",
      size: orNull(text(formData, `size_${index}`, 60).replace(/\s+/g, " ")),
      threadColor: orNull(text(formData, `thread_${index}`, 60).replace(/\s+/g, " ")),
      customerSupplied: formData.get(`csi_${index}`) === "yes",
      // Only one of the basic colors on the picker; anything else posted is dropped.
      shirtColor: isShirtColor(formData.get(`color_${index}`)) ? (formData.get(`color_${index}`) as string) : null,
    });
  }
  const extras: Array<[string, ItemKind, string]> = [
    ["setupFee", "setup", "Setup fee"],
    ["shipping", "shipping", "Shipping"],
    ["discount", "discount", "Discount"],
  ];
  for (const [field, kind, label] of extras) {
    const amountText = text(formData, field, 14);
    if (amountText === "") continue;
    const cents = parseDollars(amountText);
    if (cents === null) return "bad-item";
    if (cents > 0) items.push({ kind, description: label, style: null, quantity: 1, unitCents: cents, priceSource: "staff", fromEmail: false });
  }
  return items;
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
  const items = fromQuote ? invoice.items : readItems(formData);
  if (items === "bad-item") redirect(`${back}?error=item`);

  // Sales tax is worked out at the owner's rate unless staff untick it. It is never typed.
  const taxTreatment = fromQuote ? invoice.tax_treatment : formData.get("chargeTax") === "yes" ? "added" : "none";
  const taxCents = fromQuote ? invoice.tax_cents : taxTreatment === "added" ? salesTaxCents(items, SALES_TAX_RATE) : null;
  const fulfillment = formData.get("fulfillment");
  const terms = PAYMENT_TERMS.find((option) => option === formData.get("paymentTerms")) ?? null;

  const saved = await saveDraft(invoice.id, {
    customerId,
    items,
    fulfillment: fulfillment === "pickup" || fulfillment === "shipping" ? fulfillment : null,
    deadline: orNull(text(formData, "deadline", 120)),
    decoration: orNull(text(formData, "decoration", 200)),
    notes: orNull(text(formData, "notes", 500)),
    taxTreatment,
    taxCents,
    // Staff no longer pick a due date; Stripe still needs one.
    dueDays: invoice.due_days ?? DEFAULT_DUE_DAYS,
    paymentTerms: terms,
  });
  if (saved) await saveInvoiceDetails(invoice.id, readDetails(formData));
  redirect(`${back}?${saved ? "notice=saved" : "error=not-draft"}`);
}

const readDetails = (formData: FormData) => ({
  headline: orNull(text(formData, "headline", 120).replace(/\s+/g, " ")),
  poNumber: orNull(text(formData, "poNumber", 40).replace(/\s+/g, " ")),
});

/**
 * Invoice Details (after Invoice Fly): the headline printed under the invoice's title and the customer's PO
 * number. Only printed on the invoice and never sent to Stripe, so a finished invoice can change them too.
 */
export async function saveInvoiceDetailsAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const saved = await saveInvoiceDetails(id.data, readDetails(formData));
  redirect(`/admin/invoices/${id.data}?${saved ? "notice=details-saved" : "error=not-open"}`);
}

/**
 * Edit on a finalized, unpaid invoice (after Invoice Fly's Edit): opens a revision in the full editor.
 * Nothing changes for the customer until the revision is finalized; see finalizeInvoice.
 */
export async function reviseInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const draftId = await startRevision(id.data);
  redirect(draftId ? `/admin/invoices/${draftId}?notice=revising` : `/admin/invoices/${id.data}?error=not-revisable`);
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
  const key = uuid.safeParse(formData.get("paymentKey"));
  if (!key.success) redirect(`${back}?error=pay-again`);
  const method = PAYMENT_METHODS.find((option) => option === formData.get("method"));
  if (!method) redirect(`${back}?error=pay-method#payment`);
  const amountCents = parseDollars(text(formData, "amount", 20));
  if (amountCents === null || amountCents <= 0) redirect(`${back}?error=pay-amount#payment`);
  if (formData.get("confirm") !== "yes") redirect(`${back}?error=pay-confirm#payment`);
  const note = text(formData, "note", 120).replace(/\s+/g, " ") || null;
  const result = await recordPayment(id.data, { key: key.data, amountCents, method, note });
  redirect(`${back}?${paymentRedirect(result)}`);
}

function paymentRedirect(result: RecordPaymentResult): string {
  switch (result) {
    case "ok":
      return "notice=deposit-recorded";
    case "paid-in-full":
      return "notice=payment-recorded";
    case "pay-set-aside":
      return "notice=payment-set-aside";
    case "amount":
      return "error=pay-too-much";
    case "stripe-failed":
      return "error=pay-stripe-failed";
    default:
      return `error=${result}`;
  }
}

/** Sets aside a payment Stripe never confirmed, so a new one can be recorded. It finishes it instead if Stripe has it. */
export async function setAsidePaymentAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const back = `/admin/invoices/${id.data}`;
  const key = uuid.safeParse(formData.get("paymentKey"));
  if (!key.success) redirect(`${back}?error=pay-again`);
  if (formData.get("confirm") !== "yes") redirect(`${back}?error=set-aside-confirm`);
  redirect(`${back}?${paymentRedirect(await setAsidePayment(id.data, key.data))}`);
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
  // Throwing away a revision goes back to the invoice it was revising, which never changed.
  if (deleted && invoice?.revises_id) redirect(`/admin/invoices/${invoice.revises_id}?notice=revision-discarded`);
  redirect(deleted ? "/admin/invoices?notice=deleted" : `/admin/invoices/${id.data}?error=not-draft`);
}

/**
 * The trash can on the Invoices list, after the browser asked "are you sure". See removeInvoice for
 * what happens to each kind of invoice. Goes back to the same month or search.
 */
export async function removeInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const back = new URLSearchParams();
  const month = formData.get("month");
  const q = formData.get("q");
  if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) back.set("month", month);
  if (typeof q === "string" && q.trim()) back.set("q", q.trim().slice(0, 100));
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success || formData.get("confirm") !== "yes") {
    back.set("notice", "delete-confirm");
    redirect(`/admin/invoices?${back}`);
  }
  const result = await removeInvoice(id.data);
  back.set("notice", `remove-${result}`);
  redirect(`/admin/invoices?${back}`);
}

/** Puts an invoice deleted from the list back on it. */
export async function restoreInvoiceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/invoices");
  const restored = await restoreInvoice(id.data);
  redirect(`/admin/invoices/${id.data}?${restored ? "notice=restored" : "error=not-deleted"}`);
}

/** Turns the Text reminder buttons or the details lines on the Invoices list on or off, for a year in this browser. */
export async function setInvoiceListViewAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const setting = formData.get("setting");
  const raw = formData.get("value");
  const store = await cookies();
  const remember = (name: string, value: string) =>
    store.set(name, value, { path: "/admin", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  if (setting === "reminders" || setting === "details") remember(LIST_VIEW_COOKIES[setting], raw === "on" ? "on" : "off");
  else if (setting === "status" && isStatusFilter(raw)) remember(LIST_VIEW_COOKIES.status, raw);
  else if (setting === "group" && isListGroup(raw)) remember(LIST_VIEW_COOKIES.group, raw);
  else if (setting === "reset") {
    // Reset puts Status and Group by back to All and Monthly. The two switches keep what was picked.
    for (const name of [LIST_VIEW_COOKIES.status, LIST_VIEW_COOKIES.group]) store.set(name, "", { path: "/admin", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 0 });
  }
  const back = new URLSearchParams();
  const month = formData.get("month");
  const q = formData.get("q");
  if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) back.set("month", month);
  if (typeof q === "string" && q.trim()) back.set("q", q.trim().slice(0, 100));
  // Back with the Filters drop-down still open, so the other switch is one click away.
  back.set("filters", "open");
  redirect(`/admin/invoices?${back}`);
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
