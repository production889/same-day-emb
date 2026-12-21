import "server-only";

import { randomUUID } from "node:crypto";

import { dialable } from "@/domain/follow-up";
import type { TextContact } from "@/domain/text-contacts";
import type { TextSearch } from "@/domain/text-search";

import { pool } from "./db";

/** Storage for texts. Tables are created in db.ts. Phones are stored in +1 form. */

export type SmsKind = "follow-up" | "quote-link" | "payment-link" | "invoice-link" | "payment-reminder" | "reply" | "new-text" | "ai-reply" | "ai-mockup" | "assistant" | "inbound";

export interface SmsRow {
  id: string;
  created_at: string;
  direction: "out" | "in";
  phone: string;
  body: string;
  kind: SmsKind;
  quote_id: string | null;
  invoice_id: string | null;
  status: string | null;
  error_code: string | null;
  media_count: number;
  read_at: string | null;
  twilio_sid: string | null;
  media_saved_at: string | null;
  /** When the AI finished looking at the pictures on this text. */
  media_read_at: string | null;
  /** Ids of the pictures saved from this text. */
  media_ids: string[];
  /** Addresses on this site of the pictures sent with an outgoing text. */
  sent_media: string[];
  /** Who wrote an outgoing text, when a person did. */
  sent_by: string | null;
}

/** The last ten digits, which is how a stored phone in any format is matched to a +1 number. */
const LAST_TEN = "right(regexp_replace(coalesce($1, ''), '\\D', '', 'g'), 10)";
const lastTen = (column: string) => `right(regexp_replace(coalesce(${column}, ''), '\\D', '', 'g'), 10)`;

export async function recordOutgoing(text: {
  phone: string;
  body: string;
  kind: SmsKind;
  quoteId: string | null;
  invoiceId: string | null;
  sid: string | null;
  status: string;
  errorCode: string | null;
  /** Addresses on this site of the pictures sent with it. */
  pictures?: string[];
  sentBy?: string | null;
}): Promise<void> {
  await (await pool()).query(
    `INSERT INTO sms_messages (direction, phone, body, kind, quote_id, invoice_id, twilio_sid, status, error_code, media_count, sent_media, sent_by, read_at)
     VALUES ('out', $1, $2, $3, $4, $5, $6, $7, $8, cardinality($9::text[]), $9, $10, now())`,
    [text.phone, text.body, text.kind, text.quoteId, text.invoiceId, text.sid, text.status, text.errorCode, text.pictures ?? [], text.sentBy ?? null],
  );
}

/** Records an incoming text. Returns false when that Twilio message was already recorded (a replay). */
export async function recordIncoming(text: { phone: string; body: string; sid: string; mediaCount: number; quoteId: string | null; invoiceId: string | null }): Promise<boolean> {
  const result = await (await pool()).query(
    `INSERT INTO sms_messages (direction, phone, body, kind, quote_id, invoice_id, twilio_sid, status, media_count)
     VALUES ('in', $1, $2, 'inbound', $3, $4, $5, 'received', $6) ON CONFLICT (twilio_sid) DO NOTHING`,
    [text.phone, text.body, text.quoteId, text.invoiceId, text.sid, text.mediaCount],
  );
  return result.rowCount === 1;
}

export async function isOptedOut(phone: string): Promise<boolean> {
  const result = await (await pool()).query("SELECT 1 FROM sms_opt_outs WHERE phone = $1", [phone]);
  return result.rowCount === 1;
}

export async function setOptedOut(phone: string, optedOut: boolean): Promise<void> {
  const database = await pool();
  if (optedOut) await database.query("INSERT INTO sms_opt_outs (phone) VALUES ($1) ON CONFLICT (phone) DO NOTHING", [phone]);
  else await database.query("DELETE FROM sms_opt_outs WHERE phone = $1", [phone]);
}

export interface PhoneContext {
  name: string | null;
  /** The email on their newest request, if any. */
  quoteEmail: string | null;
  quoteId: string | null;
  invoiceId: string | null;
}

/**
 * Who a number belongs to: the newest request and invoice with that phone, and the name on them. When staff
 * linked the number to a customer, that customer's name and invoices are used.
 */
export async function contextForPhone(phone: string): Promise<PhoneContext> {
  const database = await pool();
  const link = await database.query<{ customer_id: string; name: string | null }>(
    "SELECT p.customer_id, coalesce(c.name, c.company) AS name FROM customer_phones p JOIN customers c ON c.id = p.customer_id WHERE p.phone = $1",
    [phone],
  );
  const linked = link.rows[0];
  const quote = await database.query<{ id: string; customer_name: string | null; customer_email: string | null }>(
    `SELECT id, customer_name, customer_email FROM quotes WHERE ${lastTen("customer_phone")} = ${LAST_TEN} ORDER BY updated_at DESC LIMIT 1`,
    [phone],
  );
  const invoice = await database.query<{ id: string; name: string | null }>(
    `SELECT i.id, c.name FROM invoices i JOIN customers c ON c.id = i.customer_id
      WHERE ${linked ? "c.id = $1" : `${lastTen("c.phone")} = ${LAST_TEN}`} ORDER BY i.updated_at DESC LIMIT 1`,
    [linked ? linked.customer_id : phone],
  );
  return {
    name: linked?.name ?? quote.rows[0]?.customer_name ?? invoice.rows[0]?.name ?? null,
    quoteEmail: quote.rows[0]?.customer_email ?? null,
    quoteId: quote.rows[0]?.id ?? null,
    invoiceId: invoice.rows[0]?.id ?? null,
  };
}

/** Everyone with a textable number on a request or customer record, by name. A linked customer's name wins, then the newest request's, as in contextForPhone. */
export async function listTextContacts(): Promise<TextContact[]> {
  const database = await pool();
  const people = await database.query<{ phone: string; name: string | null; company: string | null }>(
    `SELECT phone, name, company FROM (
       SELECT p.phone, c.name, c.company, 0 AS source, c.updated_at FROM customer_phones p JOIN customers c ON c.id = p.customer_id
       UNION ALL
       SELECT customer_phone AS phone, customer_name AS name, NULL AS company, 1 AS source, updated_at FROM quotes
       UNION ALL
       SELECT phone, name, company, 2 AS source, updated_at FROM customers
     ) people WHERE coalesce(phone, '') <> '' AND coalesce(name, company, '') <> '' ORDER BY source, updated_at DESC`,
  );
  const stopped = new Set((await database.query<{ phone: string }>("SELECT phone FROM sms_opt_outs")).rows.map((row) => row.phone));
  const contacts = new Map<string, TextContact>();
  for (const person of people.rows) {
    const phone = dialable(person.phone);
    if (phone === null) continue;
    const known = contacts.get(phone);
    if (known) known.company ??= person.company;
    else contacts.set(phone, { phone, name: person.name, company: person.company, optedOut: stopped.has(phone) });
  }
  return [...contacts.values()].sort((a, b) => (a.name ?? a.company ?? "").localeCompare(b.name ?? b.company ?? ""));
}

export interface ThreadSummary {
  phone: string;
  last_at: string;
  last_body: string;
  last_direction: "out" | "in";
  unread: number;
  opted_out: boolean;
}

/** One line per customer number, newest first. */
export async function listThreads(): Promise<ThreadSummary[]> {
  const result = await (await pool()).query<ThreadSummary>(
    `SELECT DISTINCT ON (m.phone) m.phone, m.created_at AS last_at, m.body AS last_body, m.direction AS last_direction,
            (SELECT count(*)::int FROM sms_messages u WHERE u.phone = m.phone AND u.direction = 'in' AND u.read_at IS NULL) AS unread,
            EXISTS (SELECT 1 FROM sms_opt_outs o WHERE o.phone = m.phone) AS opted_out
       FROM sms_messages m ORDER BY m.phone, m.created_at DESC, m.id DESC`,
  );
  return result.rows.sort((a, b) => new Date(b.last_at).getTime() - new Date(a.last_at).getTime()).slice(0, 200);
}

export interface FoundThread extends ThreadSummary {
  /** The newest message with every word searched for. Null when only the customer or number matched. */
  match: { at: string; body: string; direction: "out" | "in" } | null;
}

/** Most conversations a search shows. */
export const SEARCH_LIMIT = 50;

/**
 * Conversations where the customer's name, company or email, the number, or one of the messages matches,
 * newest first. A number staff linked to a customer is not matched to other customer records with that phone.
 */
export async function searchThreads({ words, digits }: TextSearch): Promise<FoundThread[]> {
  const hasEveryWord = (value: string) =>
    `NOT EXISTS (SELECT 1 FROM unnest($1::text[]) word WHERE strpos(translate(lower(${value}), '‘’“”', '''''""'), word) = 0)`;
  const result = await (await pool()).query<ThreadSummary & { match_at: string | null; match_body: string; match_direction: "out" | "in" }>(
    `WITH threads AS (
       SELECT DISTINCT ON (phone) phone, created_at, body, direction FROM sms_messages ORDER BY phone, created_at DESC, id DESC
     ), found AS (
       SELECT DISTINCT ON (phone) phone, created_at, body, direction FROM sms_messages WHERE ${hasEveryWord("body")} ORDER BY phone, created_at DESC, id DESC
     ), people AS (
       SELECT ${lastTen("p.phone")} AS number, concat_ws(' ', c.name, c.company, c.email) AS label FROM customer_phones p JOIN customers c ON c.id = p.customer_id
       UNION ALL
       SELECT ${lastTen("customer_phone")}, concat_ws(' ', customer_name, customer_email) FROM quotes
       UNION ALL
       SELECT ${lastTen("c.phone")}, concat_ws(' ', c.name, c.company, c.email) FROM customers c
        WHERE NOT EXISTS (SELECT 1 FROM customer_phones p WHERE ${lastTen("p.phone")} = ${lastTen("c.phone")})
     )
     SELECT t.phone, t.created_at AS last_at, t.body AS last_body, t.direction AS last_direction,
            f.created_at AS match_at, f.body AS match_body, f.direction AS match_direction,
            (SELECT count(*)::int FROM sms_messages u WHERE u.phone = t.phone AND u.direction = 'in' AND u.read_at IS NULL) AS unread,
            EXISTS (SELECT 1 FROM sms_opt_outs o WHERE o.phone = t.phone) AS opted_out
       FROM threads t LEFT JOIN found f ON f.phone = t.phone
      WHERE f.phone IS NOT NULL
         OR strpos(t.phone, $2) > 0
         OR ${lastTen("t.phone")} IN (SELECT number FROM people WHERE ${hasEveryWord("label")})
      ORDER BY t.created_at DESC LIMIT ${SEARCH_LIMIT}`,
    [words, digits],
  );
  return result.rows.map(({ match_at, match_body, match_direction, ...thread }) => ({
    ...thread,
    match: match_at === null ? null : { at: match_at, body: match_body, direction: match_direction },
  }));
}

/** The address on this site of the newest picture in each conversation, sent or received. Numbers without one are left out. */
export async function latestPictures(phones: string[]): Promise<Map<string, string>> {
  const result = await (await pool()).query<{ phone: string; path: string }>(
    `SELECT DISTINCT ON (m.phone) m.phone, coalesce(m.sent_media[cardinality(m.sent_media)], '/admin/texts/pictures/' || received.id) AS path
       FROM sms_messages m
       LEFT JOIN LATERAL (SELECT id FROM sms_media WHERE message_sid = m.twilio_sid ORDER BY created_at DESC, media_sid DESC LIMIT 1) received ON true
      WHERE m.phone = ANY($1) AND (cardinality(m.sent_media) > 0 OR received.id IS NOT NULL)
      ORDER BY m.phone, m.created_at DESC, m.id DESC`,
    [phones],
  );
  return new Map(result.rows.map((row) => [row.phone, row.path]));
}

export async function listMessages(phone: string): Promise<SmsRow[]> {
  const result = await (await pool()).query<SmsRow>(
    `SELECT id::text, created_at, direction, phone, body, kind, quote_id, invoice_id, status, error_code, media_count, read_at,
            twilio_sid, media_saved_at, media_read_at, coalesce(sent_media, '{}') AS sent_media, sent_by,
            coalesce((SELECT array_agg(m.id::text ORDER BY m.created_at, m.media_sid) FROM sms_media m WHERE m.message_sid = sms_messages.twilio_sid), '{}') AS media_ids
       FROM sms_messages WHERE phone = $1 ORDER BY created_at, id LIMIT 500`,
    [phone],
  );
  return result.rows;
}

/** The newest texts with this number, oldest first. */
export async function listRecentMessages(phone: string): Promise<Array<Pick<SmsRow, "created_at" | "direction" | "body" | "kind" | "status" | "media_count">>> {
  const result = await (await pool()).query<Pick<SmsRow, "created_at" | "direction" | "body" | "kind" | "status" | "media_count">>(
    "SELECT created_at, direction, body, kind, status, media_count FROM sms_messages WHERE phone = $1 ORDER BY created_at DESC, id DESC LIMIT 300",
    [phone],
  );
  return result.rows.reverse();
}

export interface QuoteText {
  id: string;
  created_at: string;
  phone: string;
  body: string;
  twilio_sid: string | null;
}

/** The texts the owner's assistant sent for one quote (POST /api/messages with a quoteId), oldest first. */
export async function listAssistantTexts(quoteId: string): Promise<QuoteText[]> {
  const result = await (await pool()).query<QuoteText>(
    `SELECT id::text, created_at, phone, body, twilio_sid FROM sms_messages
      WHERE quote_id = $1 AND kind = 'assistant' AND direction = 'out' AND twilio_sid IS NOT NULL ORDER BY created_at, id LIMIT 200`,
    [quoteId],
  );
  return result.rows;
}

export async function markThreadRead(phone: string): Promise<void> {
  await (await pool()).query("UPDATE sms_messages SET read_at = now() WHERE phone = $1 AND direction = 'in' AND read_at IS NULL", [phone]);
}

/**
 * Conversations where the customer wrote last and nobody has answered. A text that failed to send is not an
 * answer. Left out: numbers that replied STOP, and texts the AI is handling. The AI gets ten minutes: after
 * that something went wrong, and the customer is waiting on a person.
 */
export async function countUnansweredTexts(): Promise<number> {
  const result = await (await pool()).query<{ total: number }>(
    `SELECT count(*)::int AS total FROM (
       SELECT DISTINCT ON (phone) phone, direction, created_at FROM sms_messages
        WHERE direction = 'in' OR status IS DISTINCT FROM 'failed' ORDER BY phone, created_at DESC, id DESC
     ) newest
      WHERE direction = 'in'
        AND NOT EXISTS (SELECT 1 FROM sms_opt_outs o WHERE o.phone = newest.phone)
        AND NOT (created_at > now() - interval '10 minutes' AND EXISTS (
          SELECT 1 FROM sms_agent_sessions s JOIN quotes q ON q.id = s.quote_id
           WHERE s.phone = newest.phone AND s.ai_on AND q.status = 'in-progress'))`,
  );
  return result.rows[0]?.total ?? 0;
}

export async function countUnreadTexts(): Promise<number> {
  const result = await (await pool()).query<{ total: number }>("SELECT count(*)::int AS total FROM sms_messages WHERE direction = 'in' AND read_at IS NULL");
  return result.rows[0]?.total ?? 0;
}

/** Saves the pictures copied from one incoming text and marks the text as done. A replay saves nothing twice. */
export async function saveTextPictures(messageSid: string, pictures: Array<{ mediaSid: string; contentType: string; bytes: Uint8Array }>): Promise<void> {
  const database = await pool();
  for (const picture of pictures) {
    await database.query(
      "INSERT INTO sms_media (id, message_sid, media_sid, content_type, bytes) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (media_sid) DO NOTHING",
      [randomUUID(), messageSid, picture.mediaSid, picture.contentType, Buffer.from(picture.bytes)],
    );
  }
  await database.query("UPDATE sms_messages SET media_saved_at = now() WHERE twilio_sid = $1", [messageSid]);
}

export async function getTextPicture(id: string): Promise<{ contentType: string; bytes: Buffer } | null> {
  const result = await (await pool()).query<{ content_type: string; bytes: Buffer }>("SELECT content_type, bytes FROM sms_media WHERE id = $1", [id]);
  const row = result.rows[0];
  return row ? { contentType: row.content_type, bytes: row.bytes } : null;
}
