import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { stripeLineDescription, type InvoiceItem } from "@/domain/invoice";

import type { InvoiceRow } from "./invoice-db";

/**
 * Stripe Invoicing through the REST API, with the same key as checkout (STRIPE_SECRET_KEY).
 *
 * The flow follows Stripe's invoicing guide (docs.stripe.com/invoicing/integration, read 2026-12-04):
 * create a customer, create a draft invoice with collection_method=send_invoice, add invoice items to
 * that invoice, finalize it, and read hosted_invoice_url for the payment page. Sending is a separate
 * call. auto_advance is off, so Stripe never finalizes or emails anything on its own.
 *
 * Every write carries an Idempotency-Key, so a retry or a double click cannot create a second object.
 */

const TIMEOUT_MS = 20_000;

export interface StripeInvoice {
  id: string;
  /** draft, open, paid, uncollectible or void. */
  status: string;
  hostedUrl: string | null;
  /** Stripe's PDF of the invoice, for printing. Null until finalized. */
  pdfUrl: string | null;
  /** Stripe's own invoice number, as printed on the invoice. Null until finalized. */
  number: string | null;
  totalCents: number;
  breakdown: { subtotalCents: number | null; discountCents: number; taxCents: number; lineCount: number | null };
  amountPaidCents: number;
  /** The Stripe customer the invoice is for. */
  customerId: string | null;
  /** Marked paid outside Stripe (by staff), not paid on Stripe's page. */
  paidOutOfBand: boolean;
}

export class StripeInvoiceError extends Error {
  constructor(
    readonly status: number,
    /** Stripe's short error code, such as "resource_missing". */
    readonly code: string | null,
    /** The request field Stripe objected to, such as "amount_requested[value]". */
    readonly param: string | null = null,
    /** Stripe's own words, with emails and long numbers masked, for a refusal that has no code or field. */
    readonly reason: string | null = null,
  ) {
    super(
      `Stripe request failed with status ${status}${code ? ` (${code})` : ""}${param ? ` on ${param}` : ""}${reason ? `: ${reason}` : ""}`,
    );
  }
}

/** Stripe's error message, safe to log: emails and runs of 4+ digits masked, cut to 200 characters. */
export function maskedStripeReason(message: string): string {
  return message
    .replace(/[^\s@]+@[^\s@]+/g, "[email]")
    .replace(/\d{4,}/g, "[number]")
    .slice(0, 200);
}

function baseUrl(): string {
  // STRIPE_BASE_URL exists for tests only.
  return `${process.env.STRIPE_BASE_URL ?? "https://api.stripe.com"}/v1`;
}

async function call<T>(method: "GET" | "POST" | "DELETE", path: string, body?: URLSearchParams, idempotencyKey?: string, version?: string): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  const response = await fetch(`${baseUrl()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      ...(version ? { "Stripe-Version": version } : {}),
    },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    const error = await response.json().then(
      (data: { error?: { code?: unknown; param?: unknown; message?: unknown } }) => data.error ?? {},
      () => ({}) as { code?: unknown; param?: unknown; message?: unknown },
    );
    const code = typeof error.code === "string" ? error.code : null;
    const param = typeof error.param === "string" ? error.param.slice(0, 80) : null;
    // Only when Stripe gave neither a code nor a field is its message the one clue to what went wrong.
    const reason = code === null && param === null && typeof error.message === "string" ? maskedStripeReason(error.message) : null;
    throw new StripeInvoiceError(response.status, code, param, reason);
  }
  return (await response.json()) as T;
}

interface RawInvoice {
  id?: string;
  status?: string | null;
  hosted_invoice_url?: string | null;
  invoice_pdf?: string | null;
  number?: string | null;
  total?: number | null;
  subtotal?: number | null;
  amount_paid?: number | null;
  paid_out_of_band?: boolean | null;
  customer?: string | { id?: string } | null;
  total_discount_amounts?: Array<{ amount?: number }> | null;
  total_taxes?: Array<{ amount?: number }> | null;
  total_tax_amounts?: Array<{ amount?: number }> | null;
  lines?: { total_count?: number; data?: unknown[] } | null;
}

function toInvoice(raw: RawInvoice): StripeInvoice {
  if (!raw.id) throw new Error("Stripe response had no invoice id");
  return {
    id: raw.id,
    status: raw.status ?? "draft",
    hostedUrl: raw.hosted_invoice_url ?? null,
    pdfUrl: raw.invoice_pdf ?? null,
    number: raw.number ?? null,
    totalCents: raw.total ?? 0,
    // For explaining a total that doesn't match ours: amounts and a count only, nothing about the customer.
    breakdown: {
      subtotalCents: raw.subtotal ?? null,
      discountCents: (raw.total_discount_amounts ?? []).reduce((sum, entry) => sum + (entry.amount ?? 0), 0),
      taxCents: [...(raw.total_taxes ?? []), ...(raw.total_tax_amounts ?? [])].reduce((sum, entry) => sum + (entry.amount ?? 0), 0),
      lineCount: raw.lines?.total_count ?? raw.lines?.data?.length ?? null,
    },
    // An invoice marked paid outside Stripe may report only the deposits in amount_paid, or nothing, so it is the total.
    amountPaidCents: raw.status === "paid" && raw.paid_out_of_band ? (raw.total ?? 0) : (raw.amount_paid ?? 0),
    customerId: typeof raw.customer === "string" ? raw.customer : (raw.customer?.id ?? null),
    paidOutOfBand: raw.paid_out_of_band === true,
  };
}

const isInvoiceId = (id: string) => /^in_[A-Za-z0-9_]+$/.test(id);

/** The lines sent to Stripe, in cents. A discount is a negative line; staff-entered tax is its own line. */
export function stripeLines(invoice: Pick<InvoiceRow, "items" | "tax_treatment" | "tax_cents">): Array<{ description: string; amountCents: number }> {
  const lines = invoice.items.map((item: InvoiceItem) => {
    if (item.unitCents === null) throw new Error("An invoice line has no price");
    const amount = item.unitCents * item.quantity;
    return { description: stripeLineDescription(item), amountCents: item.kind === "discount" ? -amount : amount };
  });
  if (invoice.tax_treatment === "added" && invoice.tax_cents) lines.push({ description: "Sales tax", amountCents: invoice.tax_cents });
  return lines;
}

/** A fingerprint of everything that goes to Stripe, so a changed draft never reuses an old Stripe draft or key. */
export function contentHash(invoice: InvoiceRow): string {
  return createHash("sha256")
    .update(JSON.stringify([invoice.customer_id, invoice.customer_name, invoice.customer_email, stripeLines(invoice), invoice.due_days, invoice.notes]))
    .digest("hex")
    .slice(0, 24);
}

export async function createStripeCustomer(invoice: InvoiceRow): Promise<string> {
  const body = new URLSearchParams({ "metadata[sde_customer_id]": invoice.customer_id ?? "" });
  const name = [invoice.customer_name, invoice.customer_company].filter(Boolean).join(", ");
  if (name) body.set("name", name.slice(0, 200));
  if (invoice.customer_email) body.set("email", invoice.customer_email);
  if (invoice.customer_phone) body.set("phone", invoice.customer_phone.slice(0, 20));
  setStripeAddress(body, invoice, false);
  const fingerprint = createHash("sha256").update(body.toString()).digest("hex").slice(0, 16);
  const created = await call<{ id?: string }>("POST", "/customers", body, `sde-customer-${invoice.customer_id}-${fingerprint}`);
  if (!created.id) throw new Error("Stripe response had no customer id");
  return created.id;
}

/** The customer fields Stripe keeps. An invoice row has them, and so does the customer edit page. */
export type StripeCustomerFields = Pick<
  InvoiceRow,
  "customer_name" | "customer_company" | "customer_email" | "customer_phone" | "customer_address_line1" | "customer_address_line2" | "customer_city" | "customer_state" | "customer_postal_code"
>;

/** Puts the billing address on a Stripe customer request. Stripe prints it on invoices made after this. */
function setStripeAddress(body: URLSearchParams, customer: StripeCustomerFields, clearEmpty: boolean): void {
  const parts: Array<[string, string | null]> = [
    ["line1", customer.customer_address_line1],
    ["line2", customer.customer_address_line2],
    ["city", customer.customer_city],
    ["state", customer.customer_state],
    ["postal_code", customer.customer_postal_code],
  ];
  if (!parts.some(([, value]) => value)) return;
  for (const [key, value] of parts) if (value || clearEmpty) body.set(`address[${key}]`, (value ?? "").slice(0, 200));
  body.set("address[country]", "US");
}

export async function updateStripeCustomer(stripeCustomerId: string, invoice: StripeCustomerFields): Promise<void> {
  if (!/^cus_[A-Za-z0-9_]+$/.test(stripeCustomerId)) throw new Error("Invalid Stripe customer id");
  const body = new URLSearchParams();
  const name = [invoice.customer_name, invoice.customer_company].filter(Boolean).join(", ");
  if (name) body.set("name", name.slice(0, 200));
  body.set("email", invoice.customer_email ?? "");
  if (invoice.customer_phone) body.set("phone", invoice.customer_phone.slice(0, 20));
  setStripeAddress(body, invoice, true);
  await call("POST", `/customers/${stripeCustomerId}`, body);
}

/** Creates the empty Stripe draft. Nothing is payable and nothing is emailed until finalize. */
export async function createStripeDraft(invoice: InvoiceRow, stripeCustomerId: string, hash: string): Promise<StripeInvoice> {
  if (invoice.due_days === null) throw new Error("Invoice has no due date choice");
  const body = new URLSearchParams({
    customer: stripeCustomerId,
    collection_method: "send_invoice",
    days_until_due: String(invoice.due_days),
    auto_advance: "false",
    "metadata[sde_invoice_id]": invoice.id,
    // The invoice holds exactly the lines we add, so its total is ours. Without these, depending on the
    // account's settings and API version, Stripe can pull in the customer's leftover pending items, apply
    // a coupon saved on the customer, or add its own tax on top of our sales tax line.
    pending_invoice_items_behavior: "exclude",
    "automatic_tax[enabled]": "false",
    discounts: "",
  });
  if (invoice.notes) body.set("description", invoice.notes.slice(0, 500));
  // A revision says, in Stripe too, which of our invoices it replaces (that one is voided in Stripe).
  if (invoice.revises_id) body.set("metadata[sde_revises_invoice_id]", invoice.revises_id);
  return toInvoice(await call<RawInvoice>("POST", "/invoices", body, `sde-invoice-${invoice.id}-${hash}`));
}

/** Adds the invoice's lines to its Stripe draft. Safe to repeat: each line has its own idempotency key. */
export async function addStripeLines(invoice: InvoiceRow, stripeCustomerId: string, stripeInvoiceId: string, hash: string): Promise<void> {
  if (!isInvoiceId(stripeInvoiceId)) throw new Error("Invalid Stripe invoice id");
  for (const [index, line] of stripeLines(invoice).entries()) {
    await call(
      "POST",
      "/invoiceitems",
      new URLSearchParams({ customer: stripeCustomerId, invoice: stripeInvoiceId, currency: "usd", amount: String(line.amountCents), description: line.description }),
      `sde-invoice-${invoice.id}-${hash}-line-${index}`,
    );
  }
}

export async function finalizeStripeInvoice(stripeInvoiceId: string): Promise<StripeInvoice> {
  if (!isInvoiceId(stripeInvoiceId)) throw new Error("Invalid Stripe invoice id");
  return toInvoice(
    await call<RawInvoice>("POST", `/invoices/${stripeInvoiceId}/finalize`, new URLSearchParams({ auto_advance: "false" })),
  );
}

/** Asks Stripe to email the finalized invoice to the customer. */
export async function sendStripeInvoice(stripeInvoiceId: string): Promise<StripeInvoice> {
  if (!isInvoiceId(stripeInvoiceId)) throw new Error("Invalid Stripe invoice id");
  return toInvoice(await call<RawInvoice>("POST", `/invoices/${stripeInvoiceId}/send`));
}

/**
 * Tells Stripe a finalized invoice was paid outside Stripe (cash, check, Zelle, a card run on another
 * machine). Stripe charges nothing, marks the invoice paid and sends invoice.paid.
 */
export async function payStripeInvoiceOutOfBand(stripeInvoiceId: string): Promise<StripeInvoice> {
  if (!isInvoiceId(stripeInvoiceId)) throw new Error("Invalid Stripe invoice id");
  return toInvoice(await call<RawInvoice>("POST", `/invoices/${stripeInvoiceId}/pay`, new URLSearchParams({ paid_out_of_band: "true" }), `sde-paid-outside-${stripeInvoiceId}`));
}

/**
 * The API version for Stripe's payment records, which invoices take as part payments (a deposit). Sent on
 * those two calls only, so the account's own version still shapes every other answer.
 */
const PAYMENT_RECORDS_VERSION = "2026-09-30.endive";

/** Adds which Stripe call was refused to its error, for the log. */
function step<T>(name: string, request: Promise<T>): Promise<T> {
  return request.catch((error: unknown) => {
    if (error instanceof Error) error.message = `${name}: ${error.message}`;
    throw error;
  });
}

/**
 * Tells Stripe a payment was made outside Stripe (a deposit in cash or by Zelle, say), for the invoice's
 * customer: Stripe attaches a payment to an invoice only when both name the same customer. Returns the
 * payment record's id. No money moves. `key` makes a repeated request report it once.
 */
export async function reportStripePayment(stripeCustomerId: string, amountCents: number, method: string, key: string): Promise<string> {
  if (!/^cus_[A-Za-z0-9_]+$/.test(stripeCustomerId)) throw new Error("Invalid Stripe customer id");
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("A payment needs a positive amount");
  const now = String(Math.floor(Date.now() / 1000));
  const record = await step(
    "report_payment",
    call<{ id?: string }>(
      "POST",
      "/payment_records/report_payment",
      new URLSearchParams({
        "amount_requested[value]": String(amountCents),
        "amount_requested[currency]": "usd",
        "customer_details[customer]": stripeCustomerId,
        initiated_at: now,
        outcome: "guaranteed",
        "guaranteed[guaranteed_at]": now,
        "payment_method_details[type]": "custom",
        "payment_method_details[custom][display_name]": method,
        "processor_details[type]": "custom",
        "processor_details[custom][payment_reference]": key,
        description: `${method}, recorded by staff`,
        "metadata[sde_payment]": key,
      }),
      `sde-payment-record-${key}`,
      PAYMENT_RECORDS_VERSION,
    ),
  );
  if (!record.id || !/^[A-Za-z0-9_]+$/.test(record.id)) throw new Error("Stripe response had no payment record id");
  return record.id;
}

/** Attaches a reported payment to the invoice, which lowers what is left to pay. `key` is one per try. */
export async function attachStripePayment(stripeInvoiceId: string, paymentRecordId: string, key: string): Promise<StripeInvoice> {
  if (!isInvoiceId(stripeInvoiceId)) throw new Error("Invalid Stripe invoice id");
  return toInvoice(
    await step(
      "attach_payment",
      call<RawInvoice>("POST", `/invoices/${stripeInvoiceId}/attach_payment`, new URLSearchParams({ payment_record: paymentRecordId }), `sde-attach-${key}`, PAYMENT_RECORDS_VERSION),
    ),
  );
}

/**
 * The payment record this site reported for one payment, found by the `sde_payment` metadata it carries.
 * Used when the answer to a report was lost: the record may exist although its id never came back, and
 * Stripe keeps an idempotency key for only 24 hours, so a later retry must look before reporting again.
 * Looks through records created since `sinceUnix`, at most 1,000.
 */
export async function findStripePaymentRecord(key: string, sinceUnix: number): Promise<string | null> {
  let startingAfter: string | null = null;
  for (let page = 0; page < 10; page += 1) {
    const query = new URLSearchParams({ created_after: String(Math.max(0, Math.floor(sinceUnix))), limit: "100" });
    if (startingAfter) query.set("starting_after", startingAfter);
    const list = await step(
      "payment_records",
      call<{ data?: Array<{ id?: string; metadata?: Record<string, string> | null }>; has_more?: boolean }>("GET", `/payment_records?${query}`, undefined, undefined, PAYMENT_RECORDS_VERSION),
    );
    const found = (list.data ?? []).find((record) => record.metadata?.sde_payment === key && typeof record.id === "string");
    if (found?.id) return found.id;
    const last = list.data?.at(-1)?.id;
    if (!list.has_more || !last) return null;
    startingAfter = last;
  }
  throw new Error("Too many Stripe payment records to look through");
}

/** Whether Stripe has this payment record on the invoice already: an attach whose answer was lost may have worked. */
export async function isStripePaymentAttached(stripeInvoiceId: string, paymentRecordId: string): Promise<boolean> {
  if (!isInvoiceId(stripeInvoiceId)) throw new Error("Invalid Stripe invoice id");
  const query = new URLSearchParams({ invoice: stripeInvoiceId, "payment[type]": "payment_record", "payment[payment_record]": paymentRecordId, limit: "10" });
  const list = await step("invoice_payments", call<{ data?: Array<{ status?: string }> }>("GET", `/invoice_payments?${query}`, undefined, undefined, PAYMENT_RECORDS_VERSION));
  return (list.data ?? []).some((entry) => entry.status !== "canceled");
}

export async function voidStripeInvoice(stripeInvoiceId: string): Promise<StripeInvoice> {
  if (!isInvoiceId(stripeInvoiceId)) throw new Error("Invalid Stripe invoice id");
  return toInvoice(await call<RawInvoice>("POST", `/invoices/${stripeInvoiceId}/void`));
}

export async function getStripeInvoice(stripeInvoiceId: string): Promise<StripeInvoice> {
  if (!isInvoiceId(stripeInvoiceId)) throw new Error("Invalid Stripe invoice id");
  return toInvoice(await call<RawInvoice>("GET", `/invoices/${stripeInvoiceId}`));
}

/** Removes a Stripe draft that no longer matches the invoice. Only drafts can be deleted. */
export async function deleteStripeDraft(stripeInvoiceId: string): Promise<void> {
  if (!isInvoiceId(stripeInvoiceId)) throw new Error("Invalid Stripe invoice id");
  await call("DELETE", `/invoices/${stripeInvoiceId}`);
}

// ---------------------------------------------------------------------------
// Webhook signatures
// ---------------------------------------------------------------------------

const TOLERANCE_SECONDS = 300;

export function isWebhookConfigured(): boolean {
  return (process.env.STRIPE_WEBHOOK_SECRET ?? "").length >= 16;
}

/**
 * Checks Stripe's signature on a webhook, the way docs.stripe.com/webhooks describes for manual
 * verification: HMAC-SHA256 of "<timestamp>.<raw body>" with the endpoint's signing secret, compared
 * in constant time against every v1 entry, and a timestamp no more than five minutes old.
 */
export function isValidWebhookSignature(rawBody: string, header: string | null, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const secret = process.env.STRIPE_WEBHOOK_SECRET ?? "";
  if (secret.length < 16 || !header) return false;
  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name === "t") timestamp = value;
    else if (name === "v1") signatures.push(value);
  }
  if (timestamp === null || !/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex"));
  return signatures.some((signature) => {
    const given = Buffer.from(signature);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

