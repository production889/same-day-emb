import "server-only";

import { randomBytes, randomUUID } from "node:crypto";

import type { EmailKind, InvoiceDraft, InvoiceItem, InvoiceSource, InvoiceStatus, PaymentTerms, TaxTreatment } from "@/domain/invoice";
import type { Address } from "@/domain/address";

import { PAID_INVOICE_NOT_ON_A_PAID_QUOTE, pool, type QuoteRow } from "./db";

/**
 * Storage for invoicing: customers, invoices, the emails an invoice draft came from, and the Stripe
 * events already handled. Tables are created in db.ts.
 *
 * Duplicates are stopped by the database, not by timing: an invoice id, a quote, an email thread, an
 * email message and a Stripe event can each be recorded once.
 */

export interface CustomerRow {
  id: string;
  name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  stripe_customer_id: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  instagram: string | null;
}

const CUSTOMER_COLUMNS = "id, name, company, email, phone, stripe_customer_id, address_line1, address_line2, city, state, postal_code, instagram";

export const customerAddress = (customer: Pick<CustomerRow, "address_line1" | "address_line2" | "city" | "state" | "postal_code">): Address => ({
  line1: customer.address_line1,
  line2: customer.address_line2,
  city: customer.city,
  state: customer.state,
  postalCode: customer.postal_code,
});

export interface InvoiceRow {
  id: string;
  number: string;
  created_at: string;
  updated_at: string;
  status: InvoiceStatus;
  source: InvoiceSource;
  customer_id: string | null;
  quote_id: string | null;
  email_thread_id: string | null;
  /** The number whose text conversation this draft was read from. */
  text_phone: string | null;
  email_kind: EmailKind | null;
  needs_review: boolean;
  reviewed_at: string | null;
  /** Set when the customer wrote again on the thread after the invoice was finalized. */
  email_after_finalize_at: string | null;
  items: InvoiceItem[];
  fulfillment: "pickup" | "shipping" | null;
  deadline: string | null;
  decoration: string | null;
  notes: string | null;
  tax_treatment: TaxTreatment | null;
  tax_cents: number | null;
  due_days: number | null;
  payment_terms: PaymentTerms | null;
  /** Invoice Details: a line printed under the invoice's title, and the customer's PO number. */
  headline: string | null;
  po_number: string | null;
  /** On a revision: the finalized invoice it replaces once it is finalized itself. */
  revises_id: string | null;
  /** Set when staff deleted a finalized invoice from the Invoices list; it is hidden, not removed. */
  deleted_at: string | null;
  total_cents: number | null;
  stripe_invoice_id: string | null;
  stripe_content_hash: string | null;
  stripe_attempt: number;
  stripe_url: string | null;
  stripe_pdf_url: string | null;
  stripe_number: string | null;
  stripe_status: string | null;
  finalized_at: string | null;
  sent_at: string | null;
  paid_at: string | null;
  voided_at: string | null;
  amount_paid_cents: number | null;
  /** How the customer paid, when staff recorded a payment taken outside Stripe. Null for Stripe payments. */
  paid_note: string | null;
  customer_name: string | null;
  customer_company: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  customer_address_line1: string | null;
  customer_address_line2: string | null;
  customer_city: string | null;
  customer_state: string | null;
  customer_postal_code: string | null;
  stripe_customer_id: string | null;
}

export interface InvoiceEmailRow {
  message_id: string;
  thread_id: string;
  from_name: string | null;
  from_email: string | null;
  subject: string | null;
  body: string | null;
  attachments: string[];
  kind: EmailKind | null;
  received_at: string | null;
}

const INVOICE_SELECT = `
  SELECT i.id, i.number::text AS number, i.created_at, i.updated_at, i.status, i.source, i.customer_id, i.quote_id,
         i.email_thread_id, i.text_phone, i.email_kind, i.needs_review, i.reviewed_at, i.email_after_finalize_at, i.items,
         i.fulfillment, i.deadline, i.decoration, i.notes, i.tax_treatment, i.tax_cents, i.due_days, i.payment_terms, i.headline, i.po_number, i.revises_id, i.deleted_at, i.total_cents,
         i.stripe_invoice_id, i.stripe_content_hash, i.stripe_attempt, i.stripe_url, i.stripe_pdf_url, i.stripe_number, i.stripe_status, i.finalized_at, i.sent_at,
         i.paid_at, i.voided_at, i.amount_paid_cents, i.paid_note,
         c.name AS customer_name, c.company AS customer_company, c.email AS customer_email, c.phone AS customer_phone,
         c.stripe_customer_id, c.address_line1 AS customer_address_line1, c.address_line2 AS customer_address_line2,
         c.city AS customer_city, c.state AS customer_state, c.postal_code AS customer_postal_code
    FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id`;

export function toDraft(invoice: InvoiceRow): InvoiceDraft {
  return {
    status: invoice.status,
    source: invoice.source,
    customerName: invoice.customer_name,
    customerEmail: invoice.customer_email,
    items: invoice.items,
    fulfillment: invoice.fulfillment,
    taxTreatment: invoice.tax_treatment,
    taxCents: invoice.tax_cents,
    dueDays: invoice.due_days,
    paymentTerms: invoice.payment_terms,
    deadline: invoice.deadline,
    needsReview: invoice.needs_review,
    emailKind: invoice.email_kind,
  };
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export interface CustomerDetails {
  name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
}

export async function listCustomers(): Promise<CustomerRow[]> {
  const result = await (await pool()).query<CustomerRow>(
    `SELECT ${CUSTOMER_COLUMNS} FROM customers ORDER BY lower(coalesce(name, email, '')) LIMIT 2000`,
  );
  return result.rows;
}

export async function getCustomer(id: string): Promise<CustomerRow | null> {
  const result = await (await pool()).query<CustomerRow>(`SELECT ${CUSTOMER_COLUMNS} FROM customers WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

/** Saves the customer's billing address. Empty parts are cleared. */
export async function updateCustomerAddress(id: string, address: Address): Promise<void> {
  await (await pool()).query(
    "UPDATE customers SET address_line1 = $2, address_line2 = $3, city = $4, state = $5, postal_code = $6, updated_at = now() WHERE id = $1",
    [id, address.line1, address.line2, address.city, address.state, address.postalCode],
  );
}

/** How many customers have an address in each state and city, most first. */
export async function customerPlaces(): Promise<{ states: Array<{ state: string; total: number }>; cities: Array<{ city: string; state: string | null; total: number }>; withoutAddress: number }> {
  const database = await pool();
  const [states, cities, without] = await Promise.all([
    database.query<{ state: string; total: number }>("SELECT state, count(*)::int AS total FROM customers WHERE state IS NOT NULL GROUP BY state ORDER BY total DESC, state"),
    database.query<{ city: string; state: string | null; total: number }>(
      "SELECT initcap(lower(city)) AS city, state, count(*)::int AS total FROM customers WHERE city IS NOT NULL GROUP BY initcap(lower(city)), state ORDER BY total DESC, city LIMIT 50",
    ),
    database.query<{ total: number }>("SELECT count(*)::int AS total FROM customers WHERE state IS NULL AND city IS NULL AND postal_code IS NULL"),
  ]);
  return { states: states.rows, cities: cities.rows, withoutAddress: without.rows[0]?.total ?? 0 };
}

/** Finds the customer with this email address, or creates one. Without an email a new customer is always created. */
export async function findOrCreateCustomer(details: CustomerDetails): Promise<string> {
  const database = await pool();
  if (details.email) {
    const existing = await database.query<{ id: string }>("SELECT id FROM customers WHERE lower(email) = lower($1)", [details.email]);
    if (existing.rows[0]) return existing.rows[0].id;
  }
  const id = randomUUID();
  const inserted = await database.query<{ id: string }>(
    `INSERT INTO customers (id, name, company, email, phone) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (lower(email)) WHERE email IS NOT NULL DO UPDATE SET updated_at = now() RETURNING id`,
    [id, details.name, details.company, details.email, details.phone],
  );
  return inserted.rows[0]?.id ?? id;
}

/** Returns false when another customer already has that email address. */
export async function updateCustomer(id: string, details: CustomerDetails): Promise<boolean> {
  try {
    await (await pool()).query("UPDATE customers SET name = $2, company = $3, email = $4, phone = $5, updated_at = now() WHERE id = $1", [
      id,
      details.name,
      details.company,
      details.email,
      details.phone,
    ]);
    return true;
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return false;
    throw error;
  }
}

export async function setStripeCustomer(id: string, stripeCustomerId: string): Promise<void> {
  await (await pool()).query("UPDATE customers SET stripe_customer_id = $2, updated_at = now() WHERE id = $1", [id, stripeCustomerId]);
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

export async function listInvoices(): Promise<InvoiceRow[]> {
  const result = await (await pool()).query<InvoiceRow>(`${INVOICE_SELECT} WHERE i.deleted_at IS NULL ORDER BY i.updated_at DESC LIMIT 200`);
  return result.rows;
}

/** Invoices deleted from the list (hidden, kept), newest first, for restoring. */
export async function listDeletedInvoices(): Promise<InvoiceRow[]> {
  const result = await (await pool()).query<InvoiceRow>(`${INVOICE_SELECT} WHERE i.deleted_at IS NOT NULL ORDER BY i.deleted_at DESC LIMIT 200`);
  return result.rows;
}

/** Paid invoices for the Paid tab, leaving out those whose quote is already listed there as paid. */
export async function listPaidInvoicesForPaidTab(): Promise<InvoiceRow[]> {
  const result = await (await pool()).query<InvoiceRow>(`${INVOICE_SELECT} WHERE ${PAID_INVOICE_NOT_ON_A_PAID_QUOTE} ORDER BY i.paid_at DESC NULLS LAST LIMIT 200`);
  return result.rows;
}

export async function getInvoice(id: string): Promise<InvoiceRow | null> {
  const result = await (await pool()).query<InvoiceRow>(`${INVOICE_SELECT} WHERE i.id = $1`, [id]);
  return result.rows[0] ?? null;
}

/**
 * The customer's link token for a finished invoice, made the first time it is asked for. Drafts get none:
 * nothing reaches a customer before a person finalizes the invoice.
 */
export async function invoiceLinkToken(id: string): Promise<string | null> {
  const result = await (await pool()).query<{ public_token: string }>(
    `UPDATE invoices SET public_token = COALESCE(public_token, $2) WHERE id = $1 AND status IN ('open', 'paid') RETURNING public_token`,
    [id, randomBytes(32).toString("hex")],
  );
  return result.rows[0]?.public_token ?? null;
}

/**
 * Saves the Invoice Details headline and PO number. They are only printed on the invoice, and never sent
 * to Stripe, so they can change after the invoice is finalized.
 */
export async function saveInvoiceDetails(id: string, details: { headline: string | null; poNumber: string | null }): Promise<boolean> {
  const result = await (await pool()).query("UPDATE invoices SET headline = $2, po_number = $3, updated_at = now() WHERE id = $1 AND status <> 'void'", [
    id,
    details.headline,
    details.poNumber,
  ]);
  return (result.rowCount ?? 0) > 0;
}

/** A finished invoice by its customer link token. Drafts are never found this way. */
export async function getInvoiceByToken(token: string): Promise<InvoiceRow | null> {
  const result = await (await pool()).query<InvoiceRow>(`${INVOICE_SELECT} WHERE i.public_token = $1 AND i.status IN ('open', 'paid', 'void')`, [token]);
  return result.rows[0] ?? null;
}

export async function getInvoiceByStripeId(stripeInvoiceId: string): Promise<InvoiceRow | null> {
  const result = await (await pool()).query<InvoiceRow>(`${INVOICE_SELECT} WHERE i.stripe_invoice_id = $1`, [stripeInvoiceId]);
  return result.rows[0] ?? null;
}

export async function getInvoiceForQuote(quoteId: string): Promise<InvoiceRow | null> {
  // The live invoice first, ahead of a revision being drafted for it.
  const result = await (await pool()).query<InvoiceRow>(`${INVOICE_SELECT} WHERE i.quote_id = $1 AND i.status <> 'void' ORDER BY i.revises_id NULLS FIRST, i.created_at LIMIT 1`, [quoteId]);
  return result.rows[0] ?? null;
}

export async function listEmailsForInvoice(invoiceId: string): Promise<InvoiceEmailRow[]> {
  const result = await (await pool()).query<InvoiceEmailRow>(
    `SELECT message_id, thread_id, from_name, from_email, subject, body, attachments, kind, received_at
       FROM invoice_emails WHERE invoice_id = $1 ORDER BY received_at, created_at`,
    [invoiceId],
  );
  return result.rows;
}

/** Creates an empty manual draft. The id comes from the page, so a double click makes one draft, not two. */
/**
 * Opens a revision of a finalized, unpaid invoice: a draft copy of its customer, lines, tax and details,
 * for staff to edit in the full editor. The original is untouched and stays payable until the revision is
 * finalized. Asking again returns the same draft. Null when the invoice isn't open.
 */
export async function startRevision(originalId: string): Promise<string | null> {
  const db = await pool();
  await db.query(
    `INSERT INTO invoices (id, source, customer_id, quote_id, email_kind, items, fulfillment, deadline, decoration, notes,
                           tax_treatment, tax_cents, due_days, payment_terms, headline, po_number, revises_id)
     SELECT $2, source, customer_id, quote_id, email_kind, items, fulfillment, deadline, decoration, notes,
            tax_treatment, tax_cents, due_days, payment_terms, headline, po_number, id
       FROM invoices WHERE id = $1 AND status = 'open'
     ON CONFLICT (revises_id) WHERE revises_id IS NOT NULL AND status = 'draft' DO NOTHING`,
    [originalId, randomUUID()],
  );
  return revisionDraftOf(originalId);
}

/** The revision being drafted for this invoice, if any. */
export async function revisionDraftOf(originalId: string): Promise<string | null> {
  const result = await (await pool()).query<{ id: string }>("SELECT id FROM invoices WHERE revises_id = $1 AND status = 'draft'", [originalId]);
  return result.rows[0]?.id ?? null;
}

/** The finalized revision that replaced this invoice, if any. */
export async function replacementOf(originalId: string): Promise<{ id: string; number: string } | null> {
  const result = await (await pool()).query<{ id: string; number: string }>(
    "SELECT id, COALESCE(stripe_number, number::text) AS number FROM invoices WHERE revises_id = $1 AND status <> 'draft' ORDER BY finalized_at DESC LIMIT 1",
    [originalId],
  );
  return result.rows[0] ?? null;
}

/**
 * Gives the finalized revision the original's customer link, so the link the customer already has opens
 * the revised invoice. Both rows change in one transaction (the token is unique).
 */
export async function moveCustomerLink(fromId: string, toId: string): Promise<void> {
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    const found = await client.query<{ public_token: string | null }>("SELECT public_token FROM invoices WHERE id = $1 FOR UPDATE", [fromId]);
    const token = found.rows[0]?.public_token ?? null;
    if (token !== null) {
      await client.query("UPDATE invoices SET public_token = NULL WHERE id = $1", [fromId]);
      await client.query("UPDATE invoices SET public_token = $2 WHERE id = $1 AND public_token IS NULL", [toId, token]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Hides a finalized invoice from the back office lists (the trash can). Only paid or void ones: an
 * unpaid one is voided in Stripe first (see removeInvoice), so nobody can pay an invoice we hid. Any
 * revision being drafted for it is dropped with it.
 */
export async function hideInvoice(id: string): Promise<boolean> {
  const db = await pool();
  const result = await db.query("UPDATE invoices SET deleted_at = now() WHERE id = $1 AND status IN ('paid', 'void') AND deleted_at IS NULL", [id]);
  await db.query("DELETE FROM invoices WHERE revises_id = $1 AND status = 'draft'", [id]);
  return result.rowCount === 1;
}

/** Puts a deleted invoice back on the lists. */
export async function restoreInvoice(id: string): Promise<boolean> {
  const result = await (await pool()).query("UPDATE invoices SET deleted_at = NULL WHERE id = $1 AND deleted_at IS NOT NULL", [id]);
  return result.rowCount === 1;
}

export async function createManualInvoice(id: string): Promise<void> {
  await (await pool()).query("INSERT INTO invoices (id, source) VALUES ($1, 'manual') ON CONFLICT (id) DO NOTHING", [id]);
}

/**
 * The invoice for an approved quote, created on first call. The quote's approved lines are copied as
 * they are and marked as coming from the quote. A second call, or a double click, returns the same one.
 */
export async function createInvoiceFromQuote(quote: QuoteRow, items: InvoiceItem[]): Promise<InvoiceRow | null> {
  const existing = await getInvoiceForQuote(quote.id);
  if (existing !== null) return existing;
  const customerId = await findOrCreateCustomer({
    name: quote.customer_name,
    company: quote.company_name,
    email: quote.customer_email,
    phone: quote.customer_phone,
  });
  try {
    await (await pool()).query(
      `INSERT INTO invoices (id, source, customer_id, quote_id, items, tax_treatment, deadline, decoration)
       VALUES ($1, 'quote', $2, $3, $4::jsonb, 'in-quote', $5, $6)`,
      [
        randomUUID(),
        customerId,
        quote.id,
        JSON.stringify(items),
        quote.requested_date,
        [quote.decoration_method, quote.placement].filter(Boolean).join(", ") || null,
      ],
    );
  } catch (error) {
    // Someone else created it in the same moment: fall through and return theirs.
    if ((error as { code?: string }).code !== "23505") throw error;
  }
  return getInvoiceForQuote(quote.id);
}

/** The unfinished draft read from this number's texts, if there is one. */
export async function getTextDraft(phone: string): Promise<InvoiceRow | null> {
  const result = await (await pool()).query<InvoiceRow>(`${INVOICE_SELECT} WHERE i.text_phone = $1 AND i.status = 'draft'`, [phone]);
  return result.rows[0] ?? null;
}

/** Saves a draft read from a text conversation, for staff to review. False when that number already has one. */
export async function createTextDraft(
  id: string,
  draft: Pick<InvoiceRow, "customer_id" | "items" | "fulfillment" | "deadline" | "decoration"> & { phone: string },
): Promise<boolean> {
  const result = await (await pool()).query(
    `INSERT INTO invoices (id, source, text_phone, needs_review, customer_id, items, fulfillment, deadline, decoration)
     VALUES ($1, 'text', $2, true, $3, $4::jsonb, $5, $6, $7)
     ON CONFLICT (text_phone) WHERE text_phone IS NOT NULL AND status = 'draft' DO NOTHING`,
    [id, draft.phone, draft.customer_id, JSON.stringify(draft.items), draft.fulfillment, draft.deadline, draft.decoration],
  );
  return result.rowCount === 1;
}

export interface DraftFields {
  customerId: string | null;
  items: InvoiceItem[];
  fulfillment: "pickup" | "shipping" | null;
  deadline: string | null;
  decoration: string | null;
  notes: string | null;
  taxTreatment: TaxTreatment | null;
  taxCents: number | null;
  dueDays: number | null;
  paymentTerms: PaymentTerms | null;
}

/** Saves a draft. Returns false when the invoice is no longer a draft, or is being finalized right now. */
export async function saveDraft(id: string, fields: DraftFields): Promise<boolean> {
  const result = await (await pool()).query(
    `UPDATE invoices SET customer_id = $2, items = $3::jsonb, fulfillment = $4, deadline = $5, decoration = $6, notes = $7,
            tax_treatment = $8, tax_cents = $9, due_days = $10, payment_terms = $11, updated_at = now()
      WHERE id = $1 AND status = 'draft' AND (finalizing_at IS NULL OR finalizing_at < now() - interval '2 minutes')`,
    [
      id,
      fields.customerId,
      JSON.stringify(fields.items),
      fields.fulfillment,
      fields.deadline,
      fields.decoration,
      fields.notes,
      fields.taxTreatment,
      fields.taxCents,
      fields.dueDays,
      fields.paymentTerms,
    ],
  );
  return result.rowCount === 1;
}

export async function markReviewed(id: string): Promise<boolean> {
  const result = await (await pool()).query(
    "UPDATE invoices SET needs_review = false, reviewed_at = now(), updated_at = now() WHERE id = $1 AND status = 'draft'",
    [id],
  );
  return result.rowCount === 1;
}

/** Only an unsent draft can be deleted. */
export async function deleteDraftInvoice(id: string): Promise<boolean> {
  const result = await (await pool()).query("DELETE FROM invoices WHERE id = $1 AND status = 'draft'", [id]);
  return result.rowCount === 1;
}

/**
 * Takes the right to finalize this draft for two minutes. A second click, or a second person, gets
 * false and nothing is sent to Stripe twice.
 */
export async function claimFinalize(id: string): Promise<boolean> {
  const result = await (await pool()).query(
    `UPDATE invoices SET finalizing_at = now()
      WHERE id = $1 AND status = 'draft' AND (finalizing_at IS NULL OR finalizing_at < now() - interval '2 minutes')`,
    [id],
  );
  return result.rowCount === 1;
}

export async function releaseFinalize(id: string): Promise<void> {
  await (await pool()).query("UPDATE invoices SET finalizing_at = NULL WHERE id = $1 AND status = 'draft'", [id]);
}

/** Remembers the Stripe draft made for this invoice and what it contained, so a retry can pick it up. */
export async function setStripeDraft(id: string, stripeInvoiceId: string | null, contentHash: string | null): Promise<void> {
  // Forgetting a Stripe draft (it was deleted) moves to new idempotency keys for the next one.
  await (await pool()).query(
    `UPDATE invoices SET stripe_invoice_id = $2, stripe_content_hash = $3,
            stripe_attempt = stripe_attempt + CASE WHEN $2::text IS NULL AND stripe_invoice_id IS NOT NULL THEN 1 ELSE 0 END
      WHERE id = $1 AND status = 'draft'`,
    [id, stripeInvoiceId, contentHash],
  );
}

export async function markInvoiceOpen(
  id: string,
  stripe: { id: string; url: string | null; pdfUrl: string | null; number: string | null; status: string; totalCents: number },
): Promise<void> {
  await (await pool()).query(
    `UPDATE invoices SET status = 'open', finalized_at = now(), finalizing_at = NULL, updated_at = now(),
            stripe_invoice_id = $2, stripe_url = $3, stripe_status = $4, total_cents = $5, stripe_pdf_url = $6, stripe_number = $7
      WHERE id = $1 AND status = 'draft'`,
    [id, stripe.id, stripe.url, stripe.status, stripe.totalCents, stripe.pdfUrl, stripe.number],
  );
}

/** Keeps the links Stripe gives for a finalized invoice: its page, its PDF and its printed number. */
export async function saveStripeLinks(stripeInvoiceId: string, links: { url: string | null; pdfUrl: string | null; number: string | null }): Promise<void> {
  await (await pool()).query(
    `UPDATE invoices SET stripe_url = coalesce($2, stripe_url), stripe_pdf_url = coalesce($3, stripe_pdf_url), stripe_number = coalesce($4, stripe_number)
      WHERE stripe_invoice_id = $1 AND status <> 'draft'`,
    [stripeInvoiceId, links.url, links.pdfUrl, links.number],
  );
}

export async function markInvoiceSent(id: string): Promise<void> {
  await (await pool()).query("UPDATE invoices SET sent_at = now(), updated_at = now() WHERE id = $1 AND status IN ('open', 'paid')", [id]);
}

/**
 * Applies what Stripe says about an invoice. Only Stripe's word moves an invoice to paid or void.
 * Returns the invoice when this call is the one that changed its status, so the caller can act once.
 */
export async function applyStripeStatus(
  stripeInvoiceId: string,
  stripe: { status: string; amountPaidCents: number; url: string | null },
): Promise<InvoiceRow | null> {
  const database = await pool();
  let changed = 0;
  if (stripe.status === "paid") {
    const result = await database.query(
      `UPDATE invoices SET status = 'paid', paid_at = now(), amount_paid_cents = $2, stripe_status = 'paid', updated_at = now()
        WHERE stripe_invoice_id = $1 AND status = 'open'`,
      [stripeInvoiceId, stripe.amountPaidCents],
    );
    changed = result.rowCount ?? 0;
  } else if (stripe.status === "void") {
    const result = await database.query(
      `UPDATE invoices SET status = 'void', voided_at = now(), stripe_status = 'void', updated_at = now()
        WHERE stripe_invoice_id = $1 AND status = 'open'`,
      [stripeInvoiceId],
    );
    changed = result.rowCount ?? 0;
  } else {
    // Still open: what Stripe says was paid so far (a deposit) is kept too, so the balance shows.
    await database.query(
      "UPDATE invoices SET stripe_status = $2, stripe_url = coalesce($3, stripe_url), amount_paid_cents = $4 WHERE stripe_invoice_id = $1 AND status = 'open'",
      [stripeInvoiceId, stripe.status, stripe.url, stripe.amountPaidCents > 0 ? stripe.amountPaidCents : null],
    );
  }
  return changed === 1 ? getInvoiceByStripeId(stripeInvoiceId) : null;
}

/** Records a Stripe event id. Returns false when that event was already handled. */
export async function recordStripeEvent(id: string, type: string): Promise<boolean> {
  const result = await (await pool()).query("INSERT INTO stripe_events (id, type) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [id, type]);
  return result.rowCount === 1;
}

export async function forgetStripeEvent(id: string): Promise<void> {
  await (await pool()).query("DELETE FROM stripe_events WHERE id = $1", [id]);
}

// ---------------------------------------------------------------------------
// Email intake
// ---------------------------------------------------------------------------

export async function isEmailHandled(messageId: string): Promise<boolean> {
  const result = await (await pool()).query("SELECT 1 FROM invoice_emails WHERE message_id = $1", [messageId]);
  return result.rowCount === 1;
}

/** Earlier emails on a thread, oldest first, so the reader sees the whole conversation. */
export async function listEmailsForThread(threadId: string): Promise<InvoiceEmailRow[]> {
  const result = await (await pool()).query<InvoiceEmailRow>(
    `SELECT message_id, thread_id, from_name, from_email, subject, body, attachments, kind, received_at
       FROM invoice_emails WHERE thread_id = $1 ORDER BY received_at, created_at`,
    [threadId],
  );
  return result.rows;
}

export async function getInvoiceForThread(threadId: string): Promise<InvoiceRow | null> {
  const result = await (await pool()).query<InvoiceRow>(`${INVOICE_SELECT} WHERE i.email_thread_id = $1`, [threadId]);
  return result.rows[0] ?? null;
}

export interface IncomingEmail {
  messageId: string;
  threadId: string;
  fromName: string | null;
  fromEmail: string | null;
  subject: string | null;
  body: string;
  attachments: string[];
  receivedAt: Date;
}

export interface ThreadUpdate {
  kind: EmailKind;
  customerId: string;
  /** For a new draft: its lines. For an existing draft: the merged lines. */
  items: InvoiceItem[];
  deadline: string | null;
  decoration: string | null;
  fulfillment: "pickup" | "shipping" | null;
}

/**
 * Records one email and creates or updates the single draft for its thread, in one transaction.
 * Returns "duplicate" when the message was already handled (a replay), so nothing changes.
 * A finalized invoice is never edited: the email is attached and the invoice is flagged instead.
 */
export async function recordEmailOnThread(email: IncomingEmail, update: ThreadUpdate): Promise<"created" | "updated" | "attached" | "duplicate"> {
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    const claimed = await client.query(
      `INSERT INTO invoice_emails (message_id, thread_id, from_name, from_email, subject, body, attachments, kind, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9) ON CONFLICT (message_id) DO NOTHING`,
      [email.messageId, email.threadId, email.fromName, email.fromEmail, email.subject, email.body, JSON.stringify(email.attachments), update.kind, email.receivedAt],
    );
    if (claimed.rowCount !== 1) {
      await client.query("ROLLBACK");
      return "duplicate";
    }
    // The unique thread id makes this the one draft for the thread even if two runs overlap.
    const created = await client.query<{ id: string }>(
      `INSERT INTO invoices (id, source, customer_id, email_thread_id, email_kind, needs_review, items, deadline, decoration, fulfillment)
       VALUES ($1, 'email', $2, $3, $4, true, $5::jsonb, $6, $7, $8)
       ON CONFLICT (email_thread_id) DO NOTHING RETURNING id`,
      [randomUUID(), update.customerId, email.threadId, update.kind, JSON.stringify(update.items), update.deadline, update.decoration, update.fulfillment],
    );
    let outcome: "created" | "updated" | "attached" = "created";
    let invoiceId = created.rows[0]?.id;
    if (invoiceId === undefined) {
      const existing = await client.query<{ id: string; status: string }>("SELECT id, status FROM invoices WHERE email_thread_id = $1 FOR UPDATE", [email.threadId]);
      const row = existing.rows[0];
      if (!row) throw new Error("thread has no invoice");
      invoiceId = row.id;
      if (row.status === "draft") {
        // A follow-up only changes what it speaks to. The first email's kind stays unless this one is a real order.
        await client.query(
          `UPDATE invoices SET items = $2::jsonb, deadline = coalesce($3, deadline), decoration = coalesce($4, decoration),
                  fulfillment = coalesce($5, fulfillment), needs_review = true, updated_at = now(),
                  email_kind = CASE WHEN $6::text IN ('order', 'repeat-order') THEN $6::text ELSE email_kind END
            WHERE id = $1`,
          [invoiceId, JSON.stringify(update.items), update.deadline, update.decoration, update.fulfillment, update.kind],
        );
        outcome = "updated";
      } else {
        await client.query("UPDATE invoices SET email_after_finalize_at = now(), updated_at = now() WHERE id = $1", [invoiceId]);
        outcome = "attached";
      }
    }
    await client.query("UPDATE invoice_emails SET invoice_id = $2 WHERE message_id = $1", [email.messageId, invoiceId]);
    await client.query("COMMIT");
    return outcome;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** When the intake was first switched on. Set on the first run; mail older than this is never read. */
export async function intakeStartedAt(): Promise<Date> {
  const database = await pool();
  await database.query("INSERT INTO email_intake_state (id, started_at) VALUES (1, now()) ON CONFLICT (id) DO NOTHING");
  const result = await database.query<{ started_at: Date }>("SELECT started_at FROM email_intake_state WHERE id = 1");
  return result.rows[0]?.started_at ?? new Date();
}

export async function recordIntakeRun(result: string): Promise<void> {
  await (await pool()).query("UPDATE email_intake_state SET last_run_at = now(), last_result = $1 WHERE id = 1", [result.slice(0, 300)]);
}

export async function getIntakeState(): Promise<{ started_at: string; last_run_at: string | null; last_result: string | null } | null> {
  const result = await (await pool()).query<{ started_at: string; last_run_at: string | null; last_result: string | null }>(
    "SELECT started_at, last_run_at, last_result FROM email_intake_state WHERE id = 1",
  );
  return result.rows[0] ?? null;
}

/** Approved or paid quotes for this email address, newest first: the only place an earlier price may come from. */
export async function listApprovedQuotesForEmail(email: string): Promise<Array<{ id: string; created_at: string; product: string | null; garment_color: string | null; quantity: number | null; final_per_piece: number | null; final_total: number | null }>> {
  const result = await (await pool()).query(
    `SELECT id, created_at, product, garment_color, quantity, final_per_piece, final_total
       FROM quotes WHERE lower(customer_email) = lower($1) AND status IN ('approved', 'paid') ORDER BY created_at DESC LIMIT 5`,
    [email],
  );
  return result.rows;
}

/** Remembers an email that needs no draft (a note with no order in it), so it is not read again. */
export async function recordEmailOnly(email: IncomingEmail, kind: EmailKind): Promise<void> {
  await (await pool()).query(
    `INSERT INTO invoice_emails (message_id, thread_id, from_name, from_email, subject, body, attachments, kind, received_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9) ON CONFLICT (message_id) DO NOTHING`,
    [email.messageId, email.threadId, email.fromName, email.fromEmail, email.subject, email.body, JSON.stringify(email.attachments), kind, email.receivedAt],
  );
}

/** Notes how a payment taken outside Stripe was made. Only on an invoice Stripe has marked paid. */
export interface InvoicePayment {
  id: string;
  created_at: string;
  amount_cents: number;
  method: string;
  note: string | null;
  stripe_payment_record: string | null;
}

/** Keeps how a payment came in, once Stripe has it. The same id twice (a double click) is kept once. */
export async function addInvoicePayment(payment: {
  id: string;
  invoiceId: string;
  amountCents: number;
  method: string;
  note: string | null;
  stripePaymentRecord?: string | null;
}): Promise<void> {
  await (await pool()).query(
    "INSERT INTO invoice_payments (id, invoice_id, amount_cents, method, note, stripe_payment_record) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING",
    [payment.id, payment.invoiceId, payment.amountCents, payment.method, payment.note, payment.stripePaymentRecord ?? null],
  );
}

export type PaymentOperationState = "pending" | "done" | "set_aside";

export interface PaymentOperation {
  key: string;
  invoice_id: string;
  stripe_invoice_id: string;
  kind: "part" | "full";
  amount_cents: number;
  method: string;
  note: string | null;
  state: PaymentOperationState;
  stripe_payment_record: string | null;
  /** Someone is talking to Stripe about it right now. */
  busy: boolean;
  last_error: string | null;
  created_at: string;
  created_unix: number;
}

const OPERATION_COLUMNS = `key::text, invoice_id::text, stripe_invoice_id, kind, amount_cents, method, note, state, stripe_payment_record,
  coalesce(claimed_until > now(), false) AS busy, last_error, created_at::text, extract(epoch FROM created_at)::int AS created_unix`;

export async function getPaymentOperation(key: string): Promise<PaymentOperation | null> {
  const result = await (await pool()).query<PaymentOperation>(`SELECT ${OPERATION_COLUMNS} FROM invoice_payment_operations WHERE key = $1`, [key]);
  return result.rows[0] ?? null;
}

/** The payment on this invoice that Stripe has not confirmed yet, if there is one. */
export async function pendingPaymentOperation(invoiceId: string): Promise<PaymentOperation | null> {
  const result = await (await pool()).query<PaymentOperation>(`SELECT ${OPERATION_COLUMNS} FROM invoice_payment_operations o
      WHERE invoice_id = $1 AND state = 'pending' AND NOT EXISTS (SELECT 1 FROM invoice_payments p WHERE p.id = o.key)`, [invoiceId]);
  return result.rows[0] ?? null;
}

/**
 * Writes a new payment down before Stripe hears of it. "exists": this key was written already (a double
 * click or a second tab). "blocked": another payment on the invoice is still unfinished.
 */
export async function startPaymentOperation(operation: {
  key: string;
  invoiceId: string;
  stripeInvoiceId: string;
  kind: "part" | "full";
  amountCents: number;
  method: string;
  note: string | null;
}): Promise<"started" | "exists" | "blocked"> {
  try {
    const result = await (await pool()).query(
      `INSERT INTO invoice_payment_operations (key, invoice_id, stripe_invoice_id, kind, amount_cents, method, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (key) DO NOTHING`,
      [operation.key, operation.invoiceId, operation.stripeInvoiceId, operation.kind, operation.amountCents, operation.method, operation.note],
    );
    return result.rowCount === 1 ? "started" : "exists";
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return "blocked";
    throw error;
  }
}

/** Takes the lease on a pending payment for `seconds`. False while another request holds it. */
export async function claimPaymentOperation(key: string, seconds: number): Promise<boolean> {
  const result = await (await pool()).query(
    `UPDATE invoice_payment_operations SET claimed_until = now() + make_interval(secs => $2)
      WHERE key = $1 AND state = 'pending' AND (claimed_until IS NULL OR claimed_until < now())`,
    [key, seconds],
  );
  return result.rowCount === 1;
}

export async function releasePaymentOperation(key: string, lastError: string | null): Promise<void> {
  await (await pool()).query("UPDATE invoice_payment_operations SET claimed_until = NULL, last_error = coalesce($2, last_error) WHERE key = $1", [key, lastError]);
}

export async function setOperationRecord(key: string, recordId: string): Promise<void> {
  await (await pool()).query("UPDATE invoice_payment_operations SET stripe_payment_record = $2 WHERE key = $1 AND stripe_payment_record IS NULL", [key, recordId]);
}

export async function finishPaymentOperation(key: string, state: "done" | "set_aside", lastError: string | null = null): Promise<void> {
  await (await pool()).query(
    "UPDATE invoice_payment_operations SET state = $2, finished_at = now(), claimed_until = NULL, last_error = coalesce($3, last_error) WHERE key = $1 AND state = 'pending'",
    [key, state, lastError],
  );
}

export async function listInvoicePayments(invoiceId: string): Promise<InvoicePayment[]> {
  const result = await (await pool()).query<InvoicePayment>(
    "SELECT id::text, created_at::text, amount_cents, method, note, stripe_payment_record FROM invoice_payments WHERE invoice_id = $1 ORDER BY created_at, id",
    [invoiceId],
  );
  return result.rows;
}

export async function setPaidNote(id: string, note: string): Promise<void> {
  await (await pool()).query("UPDATE invoices SET paid_note = $2, updated_at = now() WHERE id = $1 AND status = 'paid'", [id, note]);
}
