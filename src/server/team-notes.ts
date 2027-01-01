import "server-only";

import { OWNER_KEY, type Taggable } from "@/domain/mentions";
import { isOfficeRole } from "@/domain/staff";

import type { CurrentUser } from "./auth";
import { pool } from "./db";

/**
 * Internal notes on a text conversation, and who is tagged in them. Nothing here is ever sent to a customer.
 *
 * An open tag is also what lets production staff open that conversation, and only that one. A person has one
 * open tag per conversation: tagging them again moves it to the newer note. "person" is a staff id, or "owner".
 */

const REOPEN_DAYS = 7;

export const personKey = (user: CurrentUser): string => user.staffId ?? OWNER_KEY;

export interface NoteRow {
  id: string;
  created_at: string;
  body: string;
  author: string;
  author_name: string;
}

export interface TagRow {
  person: string;
  name: string;
  tagged_at: string;
  seen_at: string | null;
  done_at: string | null;
  done_by_name: string | null;
}

export interface TaggedConversation {
  phone: string;
  note: string;
  from_name: string;
  /** The newest of: being tagged, a later text from the customer, a later note by someone else. */
  latest_at: Date;
  unread: boolean;
}

const NAME = "CASE WHEN t.person = 'owner' THEN 'Owner' ELSE coalesce(s.name, 'Someone') END";

/** Everyone who can be tagged: the owner, and shop staff whose login is on. Digitizers work outside the shop. */
export async function listTaggable(): Promise<Taggable[]> {
  const staff = await (await pool()).query<Taggable>("SELECT id::text AS key, name, username FROM staff WHERE active AND role IN ('integrator', 'front-office', 'production') ORDER BY lower(name)");
  return [...staff.rows, { key: OWNER_KEY, name: "Owner", username: "owner" }];
}

/** Saves a note and tags people in it, together. */
export async function addNote(note: { phone: string; body: string; author: string; authorName: string; tag: string[] }): Promise<void> {
  await (await pool()).query(
    `WITH note AS (INSERT INTO text_notes (phone, body, author, author_name) VALUES ($1, $2, $3, $4) RETURNING id)
     INSERT INTO text_tags (phone, person, note_id) SELECT $1, person, note.id FROM note, unnest($5::text[]) AS person
     ON CONFLICT (phone, person) WHERE done_at IS NULL DO UPDATE SET note_id = EXCLUDED.note_id, tagged_at = now(), seen_at = NULL`,
    [note.phone, note.body, note.author, note.authorName, note.tag],
  );
}

export async function listNotes(phone: string): Promise<NoteRow[]> {
  return (await (await pool()).query<NoteRow>("SELECT id::text, created_at, body, author, author_name FROM text_notes WHERE phone = $1 ORDER BY created_at, id LIMIT 500", [phone])).rows;
}

/** Who is tagged in a conversation now, then the last few who finished. */
export async function listTags(phone: string): Promise<TagRow[]> {
  const result = await (await pool()).query<TagRow>(
    `SELECT t.person, ${NAME} AS name, t.tagged_at, t.seen_at, t.done_at, t.done_by_name
       FROM text_tags t LEFT JOIN staff s ON s.id::text = t.person WHERE t.phone = $1
      ORDER BY t.done_at IS NOT NULL, t.done_at DESC, t.tagged_at LIMIT 12`,
    [phone],
  );
  const open = result.rows.filter((tag) => tag.done_at === null);
  return [...open, ...result.rows.filter((tag) => tag.done_at !== null).slice(0, 3)];
}

/** Names of the people tagged and not done, by conversation. */
export async function openTagNames(): Promise<Map<string, string[]>> {
  const result = await (await pool()).query<{ phone: string; names: string[] }>(
    `SELECT t.phone, array_agg(${NAME} ORDER BY t.tagged_at) AS names FROM text_tags t LEFT JOIN staff s ON s.id::text = t.person WHERE t.done_at IS NULL GROUP BY t.phone`,
  );
  return new Map(result.rows.map((row) => [row.phone, row.names]));
}

/** The conversations someone is tagged in and hasn't finished: new first, then the newest. */
export async function taggedConversations(person: string): Promise<TaggedConversation[]> {
  const result = await (await pool()).query<TaggedConversation>(
    `SELECT phone, note, from_name, latest_at, (seen_at IS NULL OR latest_at > seen_at) AS unread FROM (
       SELECT t.phone, t.seen_at, n.body AS note, n.author_name AS from_name,
              greatest(t.tagged_at,
                (SELECT max(m.created_at) FROM sms_messages m WHERE m.phone = t.phone AND m.direction = 'in'),
                (SELECT max(o.created_at) FROM text_notes o WHERE o.phone = t.phone AND o.author <> t.person)) AS latest_at
         FROM text_tags t JOIN text_notes n ON n.id = t.note_id WHERE t.person = $1 AND t.done_at IS NULL
     ) tagged ORDER BY unread DESC, latest_at DESC`,
    [person],
  );
  return result.rows;
}

/** Conversations someone finished themselves lately and can open again. */
export async function recentlyDone(person: string): Promise<Array<{ phone: string; done_at: string }>> {
  const result = await (await pool()).query<{ phone: string; done_at: string }>(
    `SELECT t.phone, max(t.done_at) AS done_at FROM text_tags t
      WHERE t.person = $1 AND t.done_by = $1 AND t.done_at > now() - make_interval(days => $2)
        AND NOT EXISTS (SELECT 1 FROM text_tags o WHERE o.phone = t.phone AND o.person = t.person AND (o.done_at IS NULL OR o.done_at > t.done_at))
      GROUP BY t.phone ORDER BY max(t.done_at) DESC LIMIT 20`,
    [person, REOPEN_DAYS],
  );
  return result.rows;
}

/** The owner and front office may open every conversation; production staff only those they are tagged in. */
export async function mayOpenConversation(user: CurrentUser, phone: string): Promise<boolean> {
  if (isOfficeRole(user.role)) return true;
  if (user.role !== "production") return false;
  return (await (await pool()).query("SELECT 1 FROM text_tags WHERE phone = $1 AND person = $2 AND done_at IS NULL", [phone, personKey(user)])).rowCount === 1;
}

/** The same rule for a picture a customer texted in. */
export async function mayOpenPicture(user: CurrentUser, pictureId: string): Promise<boolean> {
  if (isOfficeRole(user.role)) return true;
  const result = await (await pool()).query<{ phone: string }>("SELECT m.phone FROM sms_media p JOIN sms_messages m ON m.twilio_sid = p.message_sid WHERE p.id = $1", [pictureId]);
  return result.rows[0] !== undefined && (await mayOpenConversation(user, result.rows[0].phone));
}

/** Call before reading the conversation, so anything that arrives meanwhile still counts as new. */
export async function markTagSeen(phone: string, person: string): Promise<void> {
  await (await pool()).query("UPDATE text_tags SET seen_at = now() WHERE phone = $1 AND person = $2 AND done_at IS NULL", [phone, person]);
}

export async function finishTag(phone: string, person: string, by: { key: string; name: string }): Promise<void> {
  await (await pool()).query("UPDATE text_tags SET done_at = now(), done_by = $3, done_by_name = $4 WHERE phone = $1 AND person = $2 AND done_at IS NULL", [phone, person, by.key, by.name]);
}

/** Undoes someone's own Done. Not one the office made for them, which is how the office takes a conversation back. */
export async function reopenTag(phone: string, person: string): Promise<boolean> {
  if (!(await recentlyDone(person)).some((done) => done.phone === phone)) return false;
  const result = await (await pool()).query(
    `UPDATE text_tags SET done_at = NULL, done_by = NULL, done_by_name = NULL, seen_at = now()
      WHERE id = (SELECT id FROM text_tags WHERE phone = $1 AND person = $2 ORDER BY done_at DESC LIMIT 1) AND done_by = $2`,
    [phone, person],
  );
  return result.rowCount === 1;
}
