import "server-only";

import { BUSINESS_TIME_ZONE } from "@/config/pricing";
import type { InvoiceItem } from "@/domain/invoice";

import { pool } from "./db";
import { CUSTOMER_COLUMNS, INVOICE_SELECT, type CustomerRow, type InvoiceRow } from "./invoice-db";

/**
 * Search, filters and sorting for the Customers list. Read only. This runs in the database, so an old
 * customer is found however many newer ones there are. Invoices deleted from the Invoices list don't count.
 */

/** Rows per page. "Show more" asks for one more page. */
export const LIST_PAGE = 200;

/** Collects query values and hands back their $n places. */
function placeholders() {
  const values: unknown[] = [];
  return { values, add: (value: unknown) => `$${values.push(value)}` };
}

/** Every word must be somewhere in the text. A search that is only a phone number also matches by its digits. */
function matches(q: string, text: string, phone: string, add: (value: unknown) => string): string {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "true";
  const every = `NOT EXISTS (SELECT 1 FROM unnest(${add(words)}::text[]) AS word WHERE strpos(lower(${text}), word) = 0)`;
  const digits = q.replace(/\D/g, "");
  if (digits.length < 4 || /[a-z@]/i.test(q)) return every;
  return `(${every} OR strpos(regexp_replace(coalesce(${phone}, ''), '\\D', '', 'g'), ${add(digits)}) > 0)`;
}

// Pieces of SQL over "invoices i". Nothing typed by a person goes in these; typed values are always $n.
/** Payment is due this many days after the day it was finalized, on the shop's calendar. */
const PAYMENT_DUE = `((i.finalized_at AT TIME ZONE '${BUSINESS_TIME_ZONE}')::date + i.due_days)`;
const LINK_TEXTED = `i.id IN (SELECT invoice_id FROM sms_messages WHERE invoice_id IS NOT NULL AND direction = 'out' AND kind IN ('invoice-link', 'payment-reminder') AND status IS DISTINCT FROM 'failed')`;
/** 0 payment late, 1 draft to finish, 2 finalized but not sent, 3 waiting for payment, 4 paid, 5 void. Up to 2 needs staff. */
const priority = (today: string) => `(CASE
  WHEN i.status = 'draft' THEN 1
  WHEN i.status = 'open' AND ${PAYMENT_DUE} < ${today}::date THEN 0
  WHEN i.status = 'open' AND i.sent_at IS NULL AND NOT (${LINK_TEXTED}) THEN 2
  WHEN i.status = 'open' THEN 3
  WHEN i.status = 'paid' THEN 4
  ELSE 5 END)`;

/** An invoice as the lists show it. */
export interface ListedInvoice extends InvoiceRow {
  /** Its link was texted to the customer, so it has been sent even if it was never emailed. */
  link_texted: boolean;
}

const listed = INVOICE_SELECT.replace("SELECT", `SELECT ${LINK_TEXTED} AS link_texted,`);

export const CUSTOMER_VIEWS = ["all", "unpaid", "draft", "missing"] as const;
export type CustomerView = (typeof CUSTOMER_VIEWS)[number];

export interface CustomerSearch {
  q: string;
  view: CustomerView;
  last: "any" | "30" | "365" | "old" | "none";
  sort: "action" | "name" | "recent";
  limit: number;
  today: string;
}

export interface ListedCustomer extends CustomerRow {
  /** Their newest invoice that isn't void. */
  last_at: string | null;
  last_items: InvoiceItem[] | null;
  /** The draft or unpaid invoice that most needs attention. */
  work: ListedInvoice | null;
}

export interface CustomerResults {
  customers: ListedCustomer[];
  total: number;
  /** Every customer by view, whatever the search. */
  counts: Record<CustomerView, number>;
}

const MISSING = "(c.name IS NULL OR c.email IS NULL OR (c.city IS NULL AND c.state IS NULL AND c.postal_code IS NULL))";
const VIEW_SQL: Record<CustomerView, string> = { all: "true", unpaid: "coalesce(f.unpaid, false)", draft: "coalesce(f.draft, false)", missing: MISSING };

export async function searchCustomers(search: CustomerSearch): Promise<CustomerResults> {
  const database = await pool();
  const { values, add } = placeholders();
  const today = `${add(search.today)}::text`;
  const lastDay = `(l.created_at AT TIME ZONE '${BUSINESS_TIME_ZONE}')::date`;
  const from = `
    WITH inv AS (SELECT i.id, i.customer_id, i.status, i.items, i.created_at, ${priority(today)} AS priority FROM invoices i WHERE i.customer_id IS NOT NULL AND i.status <> 'void' AND i.deleted_at IS NULL),
         l AS (SELECT DISTINCT ON (customer_id) customer_id, created_at, items FROM inv ORDER BY customer_id, created_at DESC),
         w AS (SELECT DISTINCT ON (customer_id) customer_id, id, priority FROM inv WHERE status IN ('draft', 'open') ORDER BY customer_id, priority, created_at DESC),
         f AS (SELECT customer_id, bool_or(status = 'open') AS unpaid, bool_or(status = 'draft') AS draft FROM inv GROUP BY customer_id)`;
  const joins = "customers c LEFT JOIN l ON l.customer_id = c.id LEFT JOIN w ON w.customer_id = c.id LEFT JOIN f ON f.customer_id = c.id";
  const where = [matches(search.q, "concat_ws(' ', c.name, c.company, c.email, c.phone, c.instagram, c.city, c.state)", "c.phone", add), VIEW_SQL[search.view]];
  if (search.last === "30" || search.last === "365") where.push(`${lastDay} >= ${today}::date - ${search.last}`);
  if (search.last === "old") where.push(`${lastDay} < ${today}::date - 365`);
  if (search.last === "none") where.push("l.customer_id IS NULL");
  const name = "lower(coalesce(c.name, c.company, c.email, ''))";
  const order = {
    action: `w.priority ASC NULLS LAST, l.created_at DESC NULLS LAST, ${name}`,
    name,
    recent: `l.created_at DESC NULLS LAST, ${name}`,
  }[search.sort];
  const columns = CUSTOMER_COLUMNS.split(", ").map((column) => `c.${column}`).join(", ");

  const [rows, total, counts] = await Promise.all([
    database.query<Omit<ListedCustomer, "work"> & { work_id: string | null }>(
      `${from} SELECT ${columns}, l.created_at AS last_at, l.items AS last_items, w.id AS work_id FROM ${joins} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ${Math.floor(search.limit)}`,
      values,
    ),
    database.query<{ total: number }>(`${from} SELECT count(*)::int AS total FROM ${joins} WHERE ${where.join(" AND ")}`, values),
    database.query<Record<CustomerView, number>>(
      `SELECT ${CUSTOMER_VIEWS.map((view) => `count(*) FILTER (WHERE ${VIEW_SQL[view]})::int AS "${view}"`).join(", ")}
         FROM customers c LEFT JOIN (SELECT customer_id, bool_or(status = 'open') AS unpaid, bool_or(status = 'draft') AS draft FROM invoices WHERE customer_id IS NOT NULL AND deleted_at IS NULL GROUP BY customer_id) f ON f.customer_id = c.id`,
    ),
  ]);
  const workIds = rows.rows.flatMap((row) => (row.work_id === null ? [] : [row.work_id]));
  const work = new Map<string, ListedInvoice>();
  if (workIds.length > 0) {
    const found = await database.query<ListedInvoice>(`${listed} WHERE i.id = ANY($1::uuid[])`, [workIds]);
    for (const invoice of found.rows) work.set(invoice.id, invoice);
  }
  return {
    customers: rows.rows.map(({ work_id, ...customer }) => ({ ...customer, work: work_id === null ? null : (work.get(work_id) ?? null) })),
    total: total.rows[0]?.total ?? 0,
    counts: counts.rows[0] ?? { all: 0, unpaid: 0, draft: 0, missing: 0 },
  };
}
