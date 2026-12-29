import "server-only";

import { directKey, type ThreadKind } from "@/domain/team-messages";

import { pool } from "./db";

/**
 * Messages between people on the team. Nothing here is ever sent to a customer or shown to the AI.
 *
 * Everyone in the shop (owner, front office, production) is in the "Whole shop" conversation. A one-on-one or a
 * group is open only to its members. Callers check the role first (requireStaff); these functions check membership.
 * "person" is a staff id, or "owner" (personKey in team-notes.ts).
 */

export interface ThreadSummary {
  id: string;
  kind: ThreadKind;
  name: string | null;
  /** The other members' names. Empty for the whole shop. */
  others: string[];
  last_body: string | null;
  last_from: string | null;
  last_at: Date | null;
  /** Messages from others since this person last opened it. */
  unread: number;
}

export interface TeamMessage {
  id: string;
  created_at: string;
  author: string;
  author_name: string;
  body: string;
}

const NAME = "CASE WHEN o.person = 'owner' THEN 'Owner' ELSE coalesce(s.name, 'Someone') END";

/**
 * The conversations this person can open, newest first. A whole shop message from before someone's login was
 * made doesn't count as unread for them, so a new person isn't greeted with the shop's whole history.
 */
export async function listThreads(person: string): Promise<ThreadSummary[]> {
  const result = await (await pool()).query<ThreadSummary>(
    `WITH mine AS (
       SELECT t.id, t.kind, t.name, t.created_at,
              coalesce(mm.read_at, CASE WHEN mm.person IS NULL
                THEN coalesce((SELECT s.created_at FROM staff s WHERE s.id::text = $1), '-infinity'::timestamptz)
                ELSE '-infinity'::timestamptz END) AS seen
         FROM team_threads t LEFT JOIN team_members mm ON mm.thread_id = t.id AND mm.person = $1
        WHERE t.kind = 'shop' OR mm.person IS NOT NULL
     )
     SELECT mine.id::text AS id, mine.kind, mine.name,
            CASE WHEN mine.kind = 'shop' THEN '{}'::text[] ELSE coalesce((
              SELECT array_agg(${NAME} ORDER BY o.joined_at, o.person)
                FROM team_members o LEFT JOIN staff s ON s.id::text = o.person
               WHERE o.thread_id = mine.id AND o.person <> $1), '{}'::text[]) END AS others,
            last.body AS last_body, last.author_name AS last_from, last.created_at AS last_at,
            (SELECT count(*)::int FROM team_messages m WHERE m.thread_id = mine.id AND m.author <> $1 AND m.created_at > mine.seen) AS unread
       FROM mine
       LEFT JOIN LATERAL (SELECT body, author_name, created_at FROM team_messages m WHERE m.thread_id = mine.id ORDER BY m.id DESC LIMIT 1) last ON true
      ORDER BY coalesce(last.created_at, mine.created_at) DESC, mine.id DESC`,
    [person],
  );
  return result.rows;
}

/** The whole shop conversation, or a one-on-one or group this person is in. */
export async function mayOpenThread(person: string, thread: string): Promise<boolean> {
  const result = await (await pool()).query(
    "SELECT 1 FROM team_threads t WHERE t.id = $1 AND (t.kind = 'shop' OR EXISTS (SELECT 1 FROM team_members m WHERE m.thread_id = t.id AND m.person = $2))",
    [thread, person],
  );
  return result.rowCount === 1;
}

/** The newest messages of a conversation, oldest first. Check mayOpenThread first. */
export async function listMessages(thread: string, limit = 200): Promise<TeamMessage[]> {
  const result = await (await pool()).query<TeamMessage>(
    `SELECT newest.id::text AS id, newest.created_at, newest.author, newest.author_name, newest.body
       FROM (SELECT id, created_at, author, author_name, body FROM team_messages WHERE thread_id = $1::bigint ORDER BY id DESC LIMIT $2) newest ORDER BY newest.id`,
    [thread, limit],
  );
  return result.rows;
}

/** Call before reading the messages, so anything that arrives meanwhile still counts as new. */
export async function markThreadRead(thread: string, person: string): Promise<void> {
  await (await pool()).query(
    `INSERT INTO team_members (thread_id, person, read_at) VALUES ($1::bigint, $2, now())
     ON CONFLICT (thread_id, person) DO UPDATE SET read_at = now()`,
    [thread, person],
  );
}

/** Adds a message. Check mayOpenThread first. */
export async function addMessage(message: { thread: string; author: string; authorName: string; body: string }): Promise<void> {
  await (await pool()).query("INSERT INTO team_messages (thread_id, author, author_name, body) VALUES ($1, $2, $3, $4)", [
    message.thread,
    message.author,
    message.authorName,
    message.body,
  ]);
}

/**
 * Starts a conversation with the first message, and returns its id. With one other person it is their
 * one-on-one, which is reused if they already have one; with more it is a new group.
 */
export async function startThread(start: { author: string; authorName: string; people: string[]; name: string | null; body: string }): Promise<string> {
  const members = [...new Set([start.author, ...start.people])];
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    let thread: string;
    if (members.length === 2) {
      const key = directKey(members[0]!, members[1]!);
      await client.query("INSERT INTO team_threads (kind, direct_key, created_by) VALUES ('direct', $1, $2) ON CONFLICT (direct_key) DO NOTHING", [key, start.author]);
      thread = (await client.query<{ id: string }>("SELECT id::text FROM team_threads WHERE direct_key = $1", [key])).rows[0]!.id;
    } else {
      thread = (await client.query<{ id: string }>("INSERT INTO team_threads (kind, name, created_by) VALUES ('group', $1, $2) RETURNING id::text", [start.name, start.author])).rows[0]!.id;
    }
    await client.query("INSERT INTO team_members (thread_id, person) SELECT $1::bigint, person FROM unnest($2::text[]) AS person ON CONFLICT DO NOTHING", [thread, members]);
    await client.query("INSERT INTO team_messages (thread_id, author, author_name, body) VALUES ($1, $2, $3, $4)", [thread, start.author, start.authorName, start.body]);
    await client.query("UPDATE team_members SET read_at = now() WHERE thread_id = $1 AND person = $2", [thread, start.author]);
    await client.query("COMMIT");
    return thread;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export interface MessageAlerts {
  /** Conversations with something new. */
  unread: number;
  /** When the newest message from someone else arrived, in milliseconds. */
  latest: number;
  newest: { thread: string; kind: ThreadKind; name: string | null; others: string[]; from: string; body: string } | null;
}

/** What's new for this person, for the corner card, the sound and the menu count. */
export async function messageAlerts(person: string): Promise<MessageAlerts> {
  const threads = await listThreads(person);
  const waiting = threads.filter((thread) => thread.unread > 0);
  const latest = await (await pool()).query<{ latest: Date | null }>(
    `SELECT max(m.created_at) AS latest FROM team_messages m JOIN team_threads t ON t.id = m.thread_id
      WHERE m.author <> $1 AND (t.kind = 'shop' OR EXISTS (SELECT 1 FROM team_members mm WHERE mm.thread_id = t.id AND mm.person = $1))`,
    [person],
  );
  const first = waiting[0];
  return {
    unread: waiting.length,
    latest: latest.rows[0]?.latest?.getTime() ?? 0,
    newest: first ? { thread: first.id, kind: first.kind, name: first.name, others: first.others, from: first.last_from ?? "Someone", body: first.last_body ?? "" } : null,
  };
}
