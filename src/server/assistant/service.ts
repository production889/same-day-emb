import "server-only";

import { randomInt, randomUUID } from "node:crypto";

import { z } from "zod";

import { SALES_TAX_RATE } from "@/config/pricing";
import { canFinalize, formatCents, lineCents, problems, salesTaxCents, totals, type InvoiceItem } from "@/domain/invoice";

import { pool } from "../db";
import {
  createAssistantInvoice,
  findOrCreateCustomer,
  getCustomer,
  getInvoice,
  listInvoicesFiltered,
  saveDraft,
  searchCustomers as searchCustomerRows,
  toDraft,
  type CustomerRow,
  type DraftFields,
  type InvoiceRow,
} from "../invoice-db";
import { finalizeInvoice, isBillingOn, sendInvoice as sendInvoiceNow } from "../invoicing";
import { siteUrl } from "../site-url";
import { alertOwnerByText } from "../texting";
import { isTwilioConfigured, ownerAlertPhone } from "../twilio";
import { ApiError, invalid, notFound } from "./errors";
import { onceForKey } from "./idempotency";
import { sameHash, sha256, type Caller } from "./oauth";
import type { Scope } from "./scopes";

/**
 * What the owner's AI assistants can do, shared by the MCP tools (/api/mcp) and the REST API (/api/v1).
 * Every operation checks the caller's scopes here, validates its input, and reuses the back office's own
 * invoice code: drafts are saved with saveDraft, totals come from totals(), and finalizing and sending use
 * finalizeInvoice and sendInvoice. Totals and tax are always worked out here; an assistant never sends them.
 *
 * Nothing here charges a customer. Sending an invoice takes two calls: the first texts the owner a code
 * (and shows it on the invoice in Same Day OS), the second must carry that code.
 */

// ---------- Input shapes (zod), used by both the MCP tools and the REST routes ----------

const uuid = z.uuid();
const idempotencyKey = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{8,100}$/, "8 to 100 letters, digits, dots, dashes, colons or underscores")
  .describe("A unique key for this request, such as a UUID. Retrying with the same key never makes a second invoice or a second send.");
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();

const itemShape = z
  .object({
    kind: z.enum(["item", "setup", "shipping", "discount"]).default("item").describe("item, setup, shipping, or discount (a discount is a positive amount taken off)."),
    description: text(120).describe("What the line is, e.g. '24 black Richardson 112 hats, left chest logo'."),
    style: optionalText(80).describe("Product style, e.g. 'Richardson 112'. Leave out if not known."),
    quantity: z.number().int().min(1).max(100_000),
    unit_price_cents: z.number().int().min(0).max(10_000_000).describe("Price for one, in cents ($12.50 is 1250). Set by the owner; the server works out every total."),
  })
  .strict();

const customerInput = z
  .object({
    name: text(80),
    company: optionalText(80),
    email: z.email().max(120).nullish(),
    phone: optionalText(30),
  })
  .strict();

export const searchCustomersInput = {
  query: z.string().trim().max(120).default("").describe("Part of a name, company, email or phone number. Empty lists recent customers."),
  limit: z.number().int().min(1).max(50).default(10),
};

export const createCustomerInput = {
  name: text(80),
  company: optionalText(80),
  email: z.email().max(120).nullish().describe("If a customer already has this email, that customer is returned instead of a duplicate."),
  phone: optionalText(30),
};

const draftFields = {
  items: z.array(itemShape).min(1).max(40),
  charge_sales_tax: z.boolean().default(true).describe(`Adds California sales tax (${SALES_TAX_RATE * 100}%) on items and setup, less discounts. Shipping is not taxed. Worked out by the server.`),
  fulfillment: z.enum(["pickup", "shipping"]).nullish(),
  due_days: z.union([z.literal(1), z.literal(7), z.literal(14), z.literal(30)]).nullish().describe("Days until payment is due: 1, 7, 14 or 30."),
  deadline: z.iso.date().nullish().describe("The date the customer needs the order, YYYY-MM-DD."),
  decoration: optionalText(120).describe("e.g. 'Embroidery, left chest'."),
  notes: optionalText(1000).describe("Notes for the shop. Not shown on the customer's invoice."),
};

export const createInvoiceDraftInput = {
  idempotency_key: idempotencyKey,
  customer_id: uuid.nullish().describe("An existing customer's id, from search_customers or create_customer."),
  customer: customerInput.nullish().describe("Or the customer's details, to find (by email) or add them."),
  ...draftFields,
};

export const getInvoiceInput = { invoice_id: uuid };

export const listInvoicesInput = {
  status: z.enum(["draft", "open", "paid", "void"]).nullish().describe("draft (not sent), open (finalized, not paid), paid, or void."),
  customer_id: uuid.nullish(),
  limit: z.number().int().min(1).max(50).default(20),
};

export const updateInvoiceDraftInput = {
  invoice_id: uuid,
  customer_id: uuid.nullish(),
  items: draftFields.items.optional().describe("Replaces every line on the draft."),
  charge_sales_tax: z.boolean().optional(),
  fulfillment: draftFields.fulfillment.optional(),
  due_days: draftFields.due_days.optional(),
  deadline: draftFields.deadline.optional(),
  decoration: draftFields.decoration.optional(),
  notes: draftFields.notes.optional(),
};

export const sendInvoiceInput = {
  invoice_id: uuid,
  idempotency_key: idempotencyKey,
  approval_code: z
    .string()
    .regex(/^\d{6}$/)
    .nullish()
    .describe("Leave out on the first call: the owner is then texted a 6-digit code. Call again with the code the owner tells you."),
};

const parse = <T extends z.ZodRawShape>(shape: T, input: unknown): z.infer<z.ZodObject<T>> => {
  const result = z.object(shape).strict().safeParse(input ?? {});
  if (!result.success) {
    throw invalid(
      "Some fields are missing or not valid.",
      result.error.issues.map((issue) => ({ field: issue.path.join("."), problem: issue.message })),
    );
  }
  return result.data;
};

function need(caller: Caller, scope: Scope): void {
  if (!caller.scopes.includes(scope)) {
    throw new ApiError(403, "insufficient_scope", `This connection was not given the "${scope}" permission. The owner can reconnect and allow it.`, { required_scope: scope });
  }
}

// ---------- What the assistant sees ----------

export interface CustomerOut {
  id: string;
  name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  admin_url: string;
}

const customerOut = (row: CustomerRow): CustomerOut => ({
  id: row.id,
  name: row.name,
  company: row.company,
  email: row.email,
  phone: row.phone,
  admin_url: `${siteUrl()}/admin/customers/${row.id}`,
});

export interface InvoiceOut {
  id: string;
  number: string;
  status: InvoiceRow["status"];
  source: InvoiceRow["source"];
  customer: { id: string; name: string | null; company: string | null; email: string | null; phone: string | null } | null;
  items: Array<{ kind: InvoiceItem["kind"]; description: string; style: string | null; quantity: number; unit_price_cents: number | null; line_total_cents: number | null }>;
  totals: { subtotal_cents: number | null; discount_cents: number; tax_cents: number; total_cents: number | null; total_display: string | null };
  sales_tax: "added" | "none" | "in-quote" | null;
  fulfillment: InvoiceRow["fulfillment"];
  due_days: number | null;
  deadline: string | null;
  decoration: string | null;
  notes: string | null;
  ready_to_send: boolean;
  /** What the owner must fix before it can be sent. */
  problems: string[];
  sent_at: string | null;
  paid_at: string | null;
  stripe_invoice_number: string | null;
  admin_url: string;
  created_at: string;
  updated_at: string;
}

function invoiceOut(invoice: InvoiceRow): InvoiceOut {
  const draft = toDraft(invoice);
  const sum = totals(draft);
  // A finalized invoice's total is the one Stripe confirmed.
  const total = invoice.status === "draft" ? sum.totalCents : (invoice.total_cents ?? sum.totalCents);
  return {
    id: invoice.id,
    number: invoice.number,
    status: invoice.status,
    source: invoice.source,
    customer:
      invoice.customer_id === null
        ? null
        : { id: invoice.customer_id, name: invoice.customer_name, company: invoice.customer_company, email: invoice.customer_email, phone: invoice.customer_phone },
    items: invoice.items.map((item) => ({
      kind: item.kind,
      description: item.description,
      style: item.style,
      quantity: item.quantity,
      unit_price_cents: item.unitCents,
      line_total_cents: lineCents(item),
    })),
    totals: { subtotal_cents: sum.subtotalCents, discount_cents: sum.discountCents, tax_cents: sum.taxCents, total_cents: total, total_display: total === null ? null : formatCents(total) },
    sales_tax: invoice.tax_treatment,
    fulfillment: invoice.fulfillment,
    due_days: invoice.due_days,
    deadline: invoice.deadline,
    decoration: invoice.decoration,
    notes: invoice.notes,
    ready_to_send: invoice.status === "draft" ? canFinalize(draft) && Boolean(invoice.customer_email) : invoice.status === "open",
    problems: invoice.status === "draft" ? problems(draft).filter((problem) => problem.blocking).map((problem) => problem.text) : [],
    sent_at: invoice.sent_at,
    paid_at: invoice.paid_at,
    stripe_invoice_number: invoice.stripe_number,
    admin_url: `${siteUrl()}/admin/invoices/${invoice.id}`,
    created_at: String(invoice.created_at),
    updated_at: String(invoice.updated_at),
  };
}

// ---------- Customers ----------

export async function searchCustomers(caller: Caller, input: unknown): Promise<{ customers: CustomerOut[] }> {
  need(caller, "customers:read");
  const args = parse(searchCustomersInput, input);
  const rows = await searchCustomerRows(args.query, args.limit);
  return { customers: rows.map(customerOut) };
}

export async function createCustomer(caller: Caller, input: unknown): Promise<{ customer: CustomerOut; created: boolean }> {
  need(caller, "customers:write");
  const args = parse(createCustomerInput, input);
  const email = args.email?.toLowerCase() ?? null;
  const before = email ? (await searchCustomerRows(email, 1)).find((row) => row.email?.toLowerCase() === email) : undefined;
  const id = await findOrCreateCustomer({ name: args.name, company: args.company ?? null, email, phone: args.phone ?? null });
  const row = await getCustomer(id);
  if (row === null) throw new ApiError(500, "server_error", "The customer could not be saved. Try again.");
  return { customer: customerOut(row), created: before === undefined };
}

// ---------- Invoices ----------

const toItems = (items: z.infer<typeof itemShape>[]): InvoiceItem[] =>
  items.map((item) => ({
    kind: item.kind,
    description: item.description,
    style: item.style ?? null,
    quantity: item.quantity,
    unitCents: item.unit_price_cents,
    priceSource: "assistant",
    fromEmail: false,
  }));

/** Tax is always worked out here from the lines; an assistant only says whether to charge it. */
function taxFor(items: InvoiceItem[], charge: boolean): Pick<DraftFields, "taxTreatment" | "taxCents"> {
  const cents = charge ? salesTaxCents(items, SALES_TAX_RATE) : 0;
  return cents > 0 ? { taxTreatment: "added", taxCents: cents } : { taxTreatment: "none", taxCents: null };
}

async function customerIdFor(caller: Caller, customerId: string | null | undefined, customer: z.infer<typeof customerInput> | null | undefined): Promise<string | null> {
  if (customerId) {
    if ((await getCustomer(customerId)) === null) throw notFound("Customer");
    return customerId;
  }
  if (customer) {
    need(caller, "customers:write");
    return findOrCreateCustomer({ name: customer.name, company: customer.company ?? null, email: customer.email?.toLowerCase() ?? null, phone: customer.phone ?? null });
  }
  return null;
}

export async function createInvoiceDraft(caller: Caller, input: unknown): Promise<{ invoice: InvoiceOut; replayed: boolean }> {
  need(caller, "invoices:write");
  const args = parse(createInvoiceDraftInput, input);
  if (args.customer_id && args.customer) throw invalid("Give either customer_id or customer, not both.");
  let replayed = true;
  const result = await onceForKey(caller.grantId, args.idempotency_key, "create_invoice_draft", args, async () => {
    replayed = false;
    const items = toItems(args.items);
    const id = randomUUID();
    await createAssistantInvoice(id, {
      customerId: await customerIdFor(caller, args.customer_id, args.customer),
      items,
      ...taxFor(items, args.charge_sales_tax),
      fulfillment: args.fulfillment ?? null,
      deadline: args.deadline ?? null,
      decoration: args.decoration ?? null,
      notes: args.notes ?? null,
      dueDays: args.due_days ?? null,
    });
    return { invoice_id: id };
  });
  const invoice = await getInvoice(result.invoice_id);
  if (invoice === null) throw new ApiError(500, "server_error", "The invoice could not be saved. Try again.");
  return { invoice: invoiceOut(invoice), replayed };
}

export async function getInvoiceById(caller: Caller, input: unknown): Promise<{ invoice: InvoiceOut }> {
  need(caller, "invoices:read");
  const args = parse(getInvoiceInput, input);
  const invoice = await getInvoice(args.invoice_id);
  if (invoice === null) throw notFound("Invoice");
  return { invoice: invoiceOut(invoice) };
}

export async function listInvoices(caller: Caller, input: unknown): Promise<{ invoices: InvoiceOut[] }> {
  need(caller, "invoices:read");
  const args = parse(listInvoicesInput, input);
  const rows = await listInvoicesFiltered({ status: args.status ?? null, customerId: args.customer_id ?? null, limit: args.limit });
  return { invoices: rows.map(invoiceOut) };
}

export async function updateInvoiceDraft(caller: Caller, input: unknown): Promise<{ invoice: InvoiceOut }> {
  need(caller, "invoices:write");
  const args = parse(updateInvoiceDraftInput, input);
  const invoice = await getInvoice(args.invoice_id);
  if (invoice === null) throw notFound("Invoice");
  if (invoice.status !== "draft") throw new ApiError(409, "not_a_draft", "Only a draft can be changed. This invoice was already finalized.");
  // A quote's lines carry the price the owner approved on the quote; the assistant can't change them.
  if (invoice.source === "quote" && (args.items !== undefined || args.charge_sales_tax !== undefined)) {
    throw new ApiError(409, "approved_prices", "This invoice's lines come from a quote the owner approved, so its items and tax can't be changed here.");
  }
  const items = args.items === undefined ? invoice.items : toItems(args.items);
  const chargeTax = args.charge_sales_tax ?? invoice.tax_treatment === "added";
  const tax = invoice.source === "quote" ? { taxTreatment: invoice.tax_treatment, taxCents: invoice.tax_cents } : taxFor(items, chargeTax);
  const saved = await saveDraft(invoice.id, {
    customerId: args.customer_id === undefined || args.customer_id === null ? invoice.customer_id : await customerIdFor(caller, args.customer_id, null),
    items,
    ...tax,
    fulfillment: args.fulfillment === undefined ? invoice.fulfillment : args.fulfillment,
    deadline: args.deadline === undefined ? invoice.deadline : args.deadline,
    decoration: args.decoration === undefined ? invoice.decoration : args.decoration,
    notes: args.notes === undefined ? invoice.notes : args.notes,
    dueDays: args.due_days === undefined ? invoice.due_days : args.due_days,
  });
  if (!saved) throw new ApiError(409, "not_a_draft", "The draft is being finalized right now, or was finalized. Read it again.");
  const updated = await getInvoice(invoice.id);
  if (updated === null) throw notFound("Invoice");
  return { invoice: invoiceOut(updated) };
}

// ---------- Sending, with the owner's code ----------

const APPROVAL_MINUTES = 15;
const MAX_CODE_ATTEMPTS = 5;

/** What the owner approves: a change to any of this after the code was sent needs a new code. */
const contentHash = (invoice: InvoiceRow) =>
  sha256(
    JSON.stringify([
      invoice.items,
      invoice.tax_treatment,
      invoice.tax_cents,
      invoice.customer_id,
      invoice.customer_email,
      invoice.due_days,
      invoice.fulfillment,
      totals(toDraft(invoice)).totalCents,
    ]),
  );

export interface SendOut {
  status: "approval_required" | "sent" | "already_sent";
  message: string;
  approval_expires_at?: string;
  invoice: InvoiceOut;
}

/** The pending approval code for an invoice, for the owner's invoice page only. Never sent to the API. */
export async function pendingApprovalFor(invoiceId: string): Promise<{ code: string; created_at: string; expires_at: string; client_name: string | null } | null> {
  const result = await (await pool()).query<{ code: string; created_at: string; expires_at: string; client_name: string | null }>(
    `SELECT a.code, a.created_at::text, a.expires_at::text, c.name AS client_name
       FROM invoice_send_approvals a LEFT JOIN oauth_grants g ON g.id = a.grant_id LEFT JOIN oauth_clients c ON c.id = g.client_id
      WHERE a.invoice_id = $1 AND a.used_at IS NULL AND a.code IS NOT NULL AND a.expires_at > now() AND a.attempts < $2
      ORDER BY a.created_at DESC LIMIT 1`,
    [invoiceId, MAX_CODE_ATTEMPTS],
  );
  return result.rows[0] ?? null;
}

/**
 * Sends an invoice the owner approved. First call: checks it is ready, texts the owner a 6-digit code and
 * returns "approval_required". Second call with the code: finalizes the draft in Stripe (if it is still a
 * draft) and has Stripe email it, through the back office's own finalize and send code.
 */
export async function sendInvoice(caller: Caller, input: unknown): Promise<SendOut> {
  need(caller, "invoices:send");
  const args = parse(sendInvoiceInput, input);
  if (!args.approval_code) {
    const invoice = await sendableInvoice(args.invoice_id);
    return "message" in invoice ? invoice : requestApproval(caller, invoice);
  }
  // With a code, a retry with the same key gets the first answer back and never sends twice.
  return onceForKey(caller.grantId, args.idempotency_key, "send_invoice", { invoice_id: args.invoice_id, approval_code: args.approval_code }, async () => {
    const invoice = await sendableInvoice(args.invoice_id);
    if ("message" in invoice) return invoice;
    await checkCode(caller, invoice, args.approval_code ?? "");
    if (invoice.status === "draft") {
      const finalized = await finalizeInvoice(invoice.id);
      if (finalized !== "ok") throw new ApiError(finalized === "busy" ? 409 : 502, "finalize_failed", `The invoice couldn't be finalized (${finalized}). Nothing was sent. The owner can check it in Same Day OS.`);
    }
    const sent = await sendInvoiceNow(invoice.id, null);
    const after = (await getInvoice(invoice.id)) ?? invoice;
    if (sent !== "ok") {
      throw new ApiError(502, "send_failed", `The invoice was finalized but the email didn't go out (${sent}). The owner can resend it from Same Day OS.`, { invoice: invoiceOut(after) });
    }
    return { status: "sent" as const, message: `Invoice ${after.number} was finalized and emailed to ${after.customer_email} by Stripe.`, invoice: invoiceOut(after) };
  });
}

/** The invoice if it can be sent, an "already sent" answer, or an error saying why not. */
async function sendableInvoice(id: string): Promise<InvoiceRow | SendOut> {
  const invoice = await getInvoice(id);
  if (invoice === null) throw notFound("Invoice");
  if (invoice.status === "paid" || invoice.status === "void") throw new ApiError(409, "not_sendable", `This invoice is ${invoice.status}; there is nothing to send.`);
  if (invoice.status === "open" && invoice.sent_at !== null) {
    return { status: "already_sent", message: `Invoice ${invoice.number} was already sent to the customer.`, invoice: invoiceOut(invoice) };
  }
  if (invoice.status === "draft" && !canFinalize(toDraft(invoice))) {
    throw new ApiError(409, "not_ready", "The draft isn't ready to send. Fix what's listed in details.problems first.", { problems: invoiceOut(invoice).problems });
  }
  if (!invoice.customer_email) throw new ApiError(409, "no_email", "The customer has no email address, so Stripe can't email the invoice. Add one first.");
  if (!isBillingOn()) throw new ApiError(503, "billing_off", "Sending invoices isn't turned on for this site.");
  return invoice;
}

async function requestApproval(caller: Caller, invoice: InvoiceRow): Promise<SendOut> {
  const database = await pool();
  const recent = await database.query<{ n: number }>("SELECT count(*)::int AS n FROM invoice_send_approvals WHERE invoice_id = $1 AND created_at > now() - interval '1 hour'", [invoice.id]);
  if ((recent.rows[0]?.n ?? 0) >= 5) throw new ApiError(429, "too_many_codes", "Too many codes were asked for this invoice in the last hour. Try later, or the owner can send it from Same Day OS.");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expires = await database.query<{ expires_at: string }>(
    `INSERT INTO invoice_send_approvals (id, invoice_id, grant_id, code, code_hash, content_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7)) RETURNING expires_at::text`,
    [randomUUID(), invoice.id, caller.grantId, code, sha256(`${invoice.id}:${code}`), contentHash(invoice), APPROVAL_MINUTES],
  );
  const total = invoiceOut(invoice).totals.total_display ?? "";
  const texted =
    isTwilioConfigured() && ownerAlertPhone() !== null
      ? await alertOwnerByText(
          `Same Day OS: ${caller.clientName} wants to send invoice ${invoice.number} (${total}) to ${invoice.customer_email}. If you asked for this, give it code ${code}. It expires in ${APPROVAL_MINUTES} minutes. ${siteUrl()}/admin/invoices/${invoice.id}`,
        ).catch(() => false)
      : false;
  return {
    status: "approval_required",
    message: texted
      ? `Nothing was sent yet. A 6-digit code was texted to the owner. Ask the owner for it, then call send_invoice again with approval_code. It expires in ${APPROVAL_MINUTES} minutes.`
      : `Nothing was sent yet. The owner can find the 6-digit code on this invoice in Same Day OS (${siteUrl()}/admin/invoices/${invoice.id}). Ask the owner for it, then call send_invoice again with approval_code.`,
    approval_expires_at: expires.rows[0]?.expires_at,
    invoice: invoiceOut(invoice),
  };
}

async function checkCode(caller: Caller, invoice: InvoiceRow, code: string): Promise<void> {
  const database = await pool();
  const pending = (
    await database.query<{ id: string; code_hash: string; content_hash: string; attempts: number }>(
      `SELECT id, code_hash, content_hash, attempts FROM invoice_send_approvals
        WHERE invoice_id = $1 AND grant_id = $2 AND used_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1`,
      [invoice.id, caller.grantId],
    )
  ).rows[0];
  if (!pending) throw new ApiError(403, "approval_required", "There is no current code for this invoice. Call send_invoice without approval_code to text the owner a new one.");
  if (pending.attempts >= MAX_CODE_ATTEMPTS) throw new ApiError(403, "approval_locked", "Too many wrong codes. Ask for a new code.");
  await database.query("UPDATE invoice_send_approvals SET attempts = attempts + 1 WHERE id = $1", [pending.id]);
  if (!sameHash(sha256(`${invoice.id}:${code}`), pending.code_hash)) throw new ApiError(403, "wrong_code", "That code isn't right. Check it with the owner.");
  if (pending.content_hash !== contentHash(invoice)) {
    throw new ApiError(409, "changed_since_approval", "The invoice changed after the code was sent. Ask for a new code so the owner approves the current version.");
  }
  const used = await database.query("UPDATE invoice_send_approvals SET used_at = now(), code = NULL WHERE id = $1 AND used_at IS NULL", [pending.id]);
  if (used.rowCount !== 1) throw new ApiError(409, "approval_used", "That code was already used.");
}
