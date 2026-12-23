"use server";

import { randomBytes } from "node:crypto";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { SALES_TAX_RATE } from "@/config/pricing";
import { lineName, priceBreakdown, type ApprovedLine, type QuoteLine } from "@/domain/quote-lines";
import { writeFollowUp } from "@/server/ai/follow-up";
import { MAX_STAFF_PASSWORD, landingFor } from "@/domain/staff";
import { ADMIN_SIGN_IN_PATH, endAdminSession, isCorrectPassword, requireAdmin, signInStaff, startAdminSession } from "@/server/auth";
import { checkStaffPassword } from "@/server/staff-db";
import { approveQuote, approveQuoteItems, deleteQuote, getQuote, markQuoteEmailed, rejectQuote, markPaymentLinkSent, markQuotePaidByOwner, saveFollowUp, updateQuoteContact, isOverRateLimit, type QuoteRow } from "@/server/db";
import { sendCustomerPaymentLinkEmail, sendCustomerQuoteEmail } from "@/server/notify";
import { customerPayUrl, customerQuoteUrl } from "@/server/site-url";
import { hi, textCustomer, type TextResult } from "@/server/texting";
import { LIMITS, isLimited } from "@/server/rate-limit";
import { isStripeConfigured } from "@/server/stripe";

const quoteId = z.uuid();
const approvalSchema = z.object({
  id: quoteId,
  perPiece: z.coerce.number().positive().max(10_000),
  setupFee: z.coerce.number().min(0).max(10_000),
  otherCharges: z.coerce.number().min(0).max(100_000),
});

/** Emails the quote to the customer. Returns false when there is no address, email is not set up, or the send failed. */
async function emailQuote(quote: QuoteRow): Promise<boolean> {
  try {
    if (!(await sendCustomerQuoteEmail(quote))) return false;
    await markQuoteEmailed(quote.id);
    return true;
  } catch (error) {
    console.error("customer quote email failed:", error instanceof Error ? error.name : "unknown error");
    return false;
  }
}

/** The owner signs in with the password alone (or the username "owner"); staff with their own username and password. */
export async function signInAction(formData: FormData): Promise<void> {
  const username = (formData.get("username") ?? "").toString().trim().toLowerCase().slice(0, 60);
  if (username !== "" && username !== "owner") return signInAsStaff(username, (formData.get("password") ?? "").toString());
  if (await isLimited(LIMITS.signIn, await headers())) redirect(`${ADMIN_SIGN_IN_PATH}?error=limited`);

  const password = formData.get("password");
  if (typeof password !== "string" || !isCorrectPassword(password)) redirect(`${ADMIN_SIGN_IN_PATH}?error=wrong`);

  await startAdminSession();
  redirect(landingFor("owner"));
}

async function signInAsStaff(username: string, password: string): Promise<never> {
  const limited = (await isLimited(LIMITS.staffSignIn, await headers())) || (await isOverRateLimit("staff-sign-in-name", username, 10, 900));
  if (limited) redirect(`${ADMIN_SIGN_IN_PATH}?error=limited`);
  const person = password.length > MAX_STAFF_PASSWORD ? null : await checkStaffPassword(username, password);
  if (person === null) redirect(`${ADMIN_SIGN_IN_PATH}?error=wrong`);
  await signInStaff(person.id);
  redirect(landingFor(person.role));
}

export async function signOutAction(): Promise<void> {
  await endAdminSession();
  redirect(ADMIN_SIGN_IN_PATH);
}

export async function approveQuoteAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const rawId = quoteId.safeParse(formData.get("id"));
  const existing = rawId.success ? await getQuote(rawId.data) : null;
  if (existing !== null && existing.line_items !== null) return approveManyItems(existing, existing.line_items, formData);
  const parsed = approvalSchema.safeParse({
    id: formData.get("id"),
    perPiece: formData.get("perPiece"),
    setupFee: formData.get("setupFee"),
    otherCharges: formData.get("otherCharges") || "0",
  });
  if (!parsed.success) {
    const id = quoteId.safeParse(formData.get("id"));
    redirect(id.success ? `/admin/quotes/${id.data}?error=price` : "/admin");
  }
  // Whole cents only, so the total the customer sees matches what Stripe charges. The same sum the
  // form shows while the owner types: tax on the item and setup fee, shipping untaxed.
  const price = priceBreakdown(
    [{ quantity: existing?.quantity ?? 0, perPiece: parsed.data.perPiece }],
    parsed.data.setupFee,
    parsed.data.otherCharges,
    formData.get("chargeTax") === "yes" ? SALES_TAX_RATE : 0,
  );
  const quote = await approveQuote(
    parsed.data.id,
    {
      perPiece: Math.round(parsed.data.perPiece * 100) / 100,
      setupFee: price.setupCents / 100,
      otherCharges: (price.shippingCents + price.taxCents) / 100,
      salesTax: price.taxCents / 100,
    },
    randomBytes(32).toString("hex"),
  );
  if (quote === null) redirect(`/admin/quotes/${parsed.data.id}?error=state`);
  const emailed = await emailQuote(quote);
  const texted = await textQuoteLink(quote);
  redirect(`/admin/quotes/${quote.id}?notice=${emailed ? "approved" : "not-emailed"}&text=${texted}`);
}

const contactSchema = z.object({
  id: quoteId,
  name: z.string().trim().max(80),
  email: z.union([z.literal(""), z.email().max(120)]),
  phone: z.string().trim().max(30),
});

/** Corrects the customer's name, email or phone on a quote. */
export async function updateContactAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const parsed = contactSchema.safeParse({
    id: formData.get("id"),
    name: formData.get("name") ?? "",
    email: (formData.get("email") ?? "").toString().trim(),
    phone: formData.get("phone") ?? "",
  });
  if (!parsed.success) {
    const id = quoteId.safeParse(formData.get("id"));
    redirect(id.success ? `/admin/quotes/${id.data}?error=contact` : "/admin");
  }
  const { id, name, email, phone } = parsed.data;
  await updateQuoteContact(id, { name: name || null, email: email || null, phone: phone || null });
  redirect(`/admin/quotes/${id}?notice=contact-saved`);
}

/**
 * The owner's go-ahead on payment: releases the payment link (it starts working, and shows in the
 * customer's chat and on their quote page) and emails it to the customer.
 */
export async function sendPaymentLinkAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = quoteId.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin");
  if (!isStripeConfigured()) redirect(`/admin/quotes/${id.data}?error=stripe`);
  const quote = await getQuote(id.data);
  if (quote === null || quote.status !== "approved" || !(await markPaymentLinkSent(quote.id))) {
    redirect(`/admin/quotes/${id.data}?error=state`);
  }
  let emailed = false;
  try {
    emailed = await sendCustomerPaymentLinkEmail(quote);
  } catch (error) {
    console.error("payment link email failed:", error instanceof Error ? error.name : "unknown error");
  }
  const texted =
    quote.public_token === null
      ? "failed"
      : await textCustomer({
          phone: quote.customer_phone,
          body: `${hi(quote.customer_name)} your order with Same Day Embroidery is ready for payment. Pay securely here: ${customerPayUrl(quote.public_token)}`,
          kind: "payment-link",
          quoteId: quote.id,
        });
  redirect(`/admin/quotes/${quote.id}?notice=${emailed ? "link-sent" : "link-released"}&text=${texted}`);
}

/** Approves a quote with several items: the owner sets a price for each line on the form. */
async function approveManyItems(quote: QuoteRow, requested: QuoteLine[], formData: FormData): Promise<never> {
  const amount = (name: string, max: number) => z.coerce.number().min(0).max(max).safeParse(formData.get(name) || "0");
  const setupFee = amount("setupFee", 10_000);
  const otherCharges = amount("otherCharges", 100_000);
  const lines: ApprovedLine[] = [];
  for (const [index, line] of requested.entries()) {
    const raw = formData.get(`linePrice_${index}`);
    const price = amount(`linePrice_${index}`, 10_000);
    if (raw === null || raw === "" || !price.success) redirect(`/admin/quotes/${quote.id}?error=price`);
    // Whole cents only, so the total the customer sees matches what Stripe charges.
    lines.push({ description: lineName(line), quantity: line.quantity, perPiece: Math.round(price.data * 100) / 100 });
  }
  if (!setupFee.success || !otherCharges.success) redirect(`/admin/quotes/${quote.id}?error=price`);
  const price = priceBreakdown(lines, setupFee.data, otherCharges.data, formData.get("chargeTax") === "yes" ? SALES_TAX_RATE : 0);
  const charges = { setupFee: price.setupCents / 100, otherCharges: (price.shippingCents + price.taxCents) / 100, salesTax: price.taxCents / 100 };
  const total = price.totalCents;
  if (total <= 0) redirect(`/admin/quotes/${quote.id}?error=price`);
  const approved = await approveQuoteItems(quote.id, lines, charges, total / 100, randomBytes(32).toString("hex"));
  if (approved === null) redirect(`/admin/quotes/${quote.id}?error=state`);
  const emailed = await emailQuote(approved);
  const texted = await textQuoteLink(approved);
  redirect(`/admin/quotes/${approved.id}?notice=${emailed ? "approved" : "not-emailed"}&text=${texted}`);
}

/** Texts the customer the link to their approved quote. */
async function textQuoteLink(quote: QuoteRow): Promise<TextResult> {
  if (quote.public_token === null) return "failed";
  return textCustomer({
    phone: quote.customer_phone,
    body: `${hi(quote.customer_name)} your quote from Same Day Embroidery is ready: ${customerQuoteUrl(quote.public_token)}`,
    kind: "quote-link",
    quoteId: quote.id,
  });
}

/** Sends the follow-up (as edited on the page) from the shop's texting number. */
export async function textFollowUpAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = quoteId.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin");
  const quote = await getQuote(id.data);
  if (quote === null) redirect("/admin");
  const body = (formData.get("body") ?? "").toString().replace(/\r/g, "").trim().slice(0, 600);
  if (body === "") redirect(`/admin/quotes/${quote.id}?error=text-empty#follow-up`);
  const result = await textCustomer({ phone: quote.customer_phone, body, kind: "follow-up", quoteId: quote.id });
  redirect(`/admin/quotes/${quote.id}?text=${result}#follow-up`);
}

/** Writes a follow-up message for this request, from its conversation and where it stands. Sends nothing. */
export async function writeFollowUpAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = quoteId.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin");
  const quote = await getQuote(id.data);
  if (quote === null) redirect("/admin");
  const draft = await writeFollowUp(quote);
  if (draft === null) redirect(`/admin/quotes/${quote.id}?error=state`);
  await saveFollowUp(quote.id, draft);
  redirect(`/admin/quotes/${quote.id}?notice=${draft.source === "ai" ? "follow-up-ready" : "follow-up-stock"}#follow-up`);
}

/** Sends the quote email again, for an approved quote that has not been paid. */
export async function resendQuoteEmailAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = quoteId.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin");
  const quote = await getQuote(id.data);
  if (quote === null || quote.status !== "approved") redirect(`/admin/quotes/${id.data}?error=state`);
  const emailed = await emailQuote(quote);
  redirect(`/admin/quotes/${quote.id}?notice=${emailed ? "emailed" : "not-emailed"}`);
}

const markPaidSchema = z.object({
  id: quoteId,
  amount: z.coerce.number().positive().max(1_000_000),
  note: z.string().trim().max(120),
});

/** Records a payment the owner took outside the site's pay button. */
export async function markPaidAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const parsed = markPaidSchema.safeParse({
    id: formData.get("id"),
    amount: formData.get("amount"),
    note: formData.get("note") ?? "",
  });
  if (!parsed.success) {
    const id = quoteId.safeParse(formData.get("id"));
    redirect(id.success ? `/admin/quotes/${id.data}?error=paid-amount` : "/admin");
  }
  const saved = await markQuotePaidByOwner(parsed.data.id, parsed.data.amount, parsed.data.note || "Recorded by owner");
  redirect(`/admin/quotes/${parsed.data.id}?${saved ? "notice=marked-paid" : "error=state"}`);
}

/** Deletes a request for good. The form carries a ticked "I understand" box, so one stray click cannot do it. */
export async function deleteQuoteAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = quoteId.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin");
  if (formData.get("confirm") !== "yes") redirect(`/admin/quotes/${id.data}?error=delete-confirm`);
  const deleted = await deleteQuote(id.data);
  redirect(deleted ? "/admin?notice=deleted" : `/admin/quotes/${id.data}?error=delete-paid`);
}

export async function rejectQuoteAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = quoteId.safeParse(formData.get("id"));
  if (!id.success) redirect("/admin");
  const saved = await rejectQuote(id.data);
  redirect(`/admin/quotes/${id.data}${saved ? "" : "?error=state"}`);
}
