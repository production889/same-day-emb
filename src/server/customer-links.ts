import "server-only";

import { dialable } from "@/domain/follow-up";

import { pool } from "./db";
import { findOrCreateCustomer, getCustomer, type CustomerRow } from "./invoice-db";

/**
 * Which customer a text conversation belongs to. Staff's own choice (customer_phones) always wins. Without
 * one, a customer is matched by phone only when exactly one has that number: a wrong match could show one
 * customer's conversations under another, so names are never used to guess.
 */

const lastTen = (value: string) => `right(regexp_replace(coalesce(${value}, ''), '\\D', '', 'g'), 10)`;

export interface PhoneCustomer {
  customer: CustomerRow | null;
  /** True when staff linked this number themselves. */
  linked: boolean;
  /** How many customer records have this number, when nobody has chosen one. */
  sharedBy: number;
}

export async function customerForPhone(phone: string): Promise<PhoneCustomer> {
  const database = await pool();
  const link = await database.query<{ customer_id: string }>("SELECT customer_id FROM customer_phones WHERE phone = $1", [phone]);
  if (link.rows[0]) return { customer: await getCustomer(link.rows[0].customer_id), linked: true, sharedBy: 1 };
  const matches = await database.query<{ id: string }>(`SELECT id FROM customers WHERE ${lastTen("phone")} = ${lastTen("$1")}`, [phone]);
  const only = matches.rows.length === 1 ? matches.rows[0] : undefined;
  return { customer: only ? await getCustomer(only.id) : null, linked: false, sharedBy: matches.rows.length };
}

/** Links a number to a customer, replacing an earlier choice. Their record gets the number if it has none. False when the customer is gone. */
export async function linkPhone(phone: string, customerId: string): Promise<boolean> {
  const database = await pool();
  const linked = await database.query(
    `INSERT INTO customer_phones (phone, customer_id) SELECT $1, id FROM customers WHERE id = $2
     ON CONFLICT (phone) DO UPDATE SET customer_id = EXCLUDED.customer_id, created_at = now()`,
    [phone, customerId],
  );
  if (linked.rowCount !== 1) return false;
  await database.query("UPDATE customers SET phone = $2, updated_at = now() WHERE id = $1 AND coalesce(phone, '') = ''", [customerId, phone]);
  return true;
}

export async function unlinkPhone(phone: string): Promise<void> {
  await (await pool()).query("DELETE FROM customer_phones WHERE phone = $1", [phone]);
}

/**
 * Adds a customer from a conversation and links the number. If a customer already has that email, it is the
 * same person: the number is linked to them, and what is already on their record is kept.
 */
export async function addCustomerForPhone(phone: string, details: { name: string | null; company: string | null; email: string | null; instagram: string | null }): Promise<void> {
  const id = await findOrCreateCustomer({ name: details.name, company: details.company, email: details.email, phone });
  await (await pool()).query(
    "UPDATE customers SET name = coalesce(name, $2), company = coalesce(company, $3), instagram = coalesce(instagram, $4), updated_at = now() WHERE id = $1",
    [id, details.name, details.company, details.instagram],
  );
  await linkPhone(phone, id);
}

export async function setCustomerInstagram(id: string, instagram: string | null): Promise<void> {
  await (await pool()).query("UPDATE customers SET instagram = $2, updated_at = now() WHERE id = $1", [id, instagram]);
}

/** The numbers whose text conversations belong to this customer. */
export async function textPhonesForCustomer(customer: CustomerRow): Promise<string[]> {
  const linked = await (await pool()).query<{ phone: string }>("SELECT phone FROM customer_phones WHERE customer_id = $1", [customer.id]);
  const phones = new Set(linked.rows.map((row) => row.phone));
  const own = dialable(customer.phone);
  if (own !== null && (await customerForPhone(own)).customer?.id === customer.id) phones.add(own);
  if (phones.size === 0) return [];
  const texted = await (await pool()).query<{ phone: string }>("SELECT DISTINCT phone FROM sms_messages WHERE phone = ANY($1) ORDER BY phone", [[...phones]]);
  return texted.rows.map((row) => row.phone);
}
