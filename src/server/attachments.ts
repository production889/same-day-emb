import "server-only";

import { randomUUID } from "node:crypto";

import { LIBRARY_OWNER_ID, checkFile, partCount, partSize, type FileKind, type FileProblem } from "@/domain/files";

import { pool } from "./db";

/** Where a file is kept. "library" is a design in the digitizing library alone, with no customer; its owner id is LIBRARY_OWNER_ID. */
export type OwnerType = "invoice" | "quote" | "customer" | "library";
export const OWNER_TYPES: OwnerType[] = ["invoice", "quote", "customer", "library"];

export interface AttachmentRow {
  id: string;
  created_at: string;
  owner_type: OwnerType;
  owner_id: string;
  file_name: string;
  kind: FileKind;
  content_type: string;
  size: number;
  customer_can_see: boolean;
}

const COLUMNS = "id, created_at::text, owner_type, owner_id, file_name, kind, content_type, size, customer_can_see";

/** True when the invoice, quote or customer exists. */
export async function ownerExists(ownerType: OwnerType, ownerId: string): Promise<boolean> {
  if (ownerType === "library") return ownerId === LIBRARY_OWNER_ID;
  const table = ownerType === "invoice" ? "invoices" : ownerType === "quote" ? "quotes" : "customers";
  const result = await (await pool()).query(`SELECT 1 FROM ${table} WHERE id = $1`, [ownerId]);
  return (result.rowCount ?? 0) > 0;
}

export async function saveAttachment(file: {
  ownerType: OwnerType;
  ownerId: string;
  fileName: string;
  kind: FileKind;
  contentType: string;
  bytes: Uint8Array;
  customerCanSee: boolean;
}): Promise<string> {
  const id = randomUUID();
  await (await pool()).query(
    `INSERT INTO attachments (id, owner_type, owner_id, file_name, kind, content_type, size, bytes, customer_can_see) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, file.ownerType, file.ownerId, file.fileName, file.kind, file.contentType, file.bytes.byteLength, Buffer.from(file.bytes), file.customerCanSee && file.ownerType === "quote" && file.kind === "image"],
  );
  return id;
}

export async function listAttachments(ownerType: OwnerType, ownerIds: string[]): Promise<AttachmentRow[]> {
  if (ownerIds.length === 0) return [];
  const result = await (await pool()).query<AttachmentRow>(`SELECT ${COLUMNS} FROM attachments WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) ORDER BY created_at`, [ownerType, ownerIds]);
  return result.rows;
}

/** A file's details, without its contents. */
export async function getAttachment(id: string): Promise<AttachmentRow | null> {
  const result = await (await pool()).query<AttachmentRow>(`SELECT ${COLUMNS} FROM attachments WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

const READ_BYTES = 2 * 1024 * 1024;

/**
 * A file's contents, read from the database a piece at a time. Vercel refuses a response over 4.5 MB
 * unless it is streamed, so files must be sent this way.
 */
export function attachmentStream(file: AttachmentRow): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const result = await (await pool()).query<{ bytes: Buffer }>("SELECT substring(bytes FROM $2::int FOR $3::int) AS bytes FROM attachments WHERE id = $1", [file.id, sent + 1, READ_BYTES]);
        const bytes = result.rows[0]?.bytes;
        // Removed while it was being sent: fail the download rather than end it short.
        if (!bytes || bytes.byteLength === 0) throw new Error("The file is no longer there");
        sent += bytes.byteLength;
        controller.enqueue(new Uint8Array(bytes));
        if (sent >= file.size) controller.close();
      },
    },
    { highWaterMark: 0 },
  );
}

/** Starts a file that will arrive in parts. Its name and size are already checked. */
export async function startUpload(file: { ownerType: OwnerType; ownerId: string; fileName: string; size: number; customerCanSee: boolean }): Promise<string> {
  const database = await pool();
  await database.query("DELETE FROM attachment_uploads WHERE created_at < now() - interval '1 day'");
  const id = randomUUID();
  await database.query("INSERT INTO attachment_uploads (id, owner_type, owner_id, file_name, size, customer_can_see) VALUES ($1, $2, $3, $4, $5, $6)", [id, file.ownerType, file.ownerId, file.fileName, file.size, file.customerCanSee]);
  return id;
}

/** Keeps one part. Sending the same part again replaces it, so a retry is safe. */
export async function savePart(uploadId: string, part: number, bytes: Uint8Array): Promise<"saved" | "missing" | "wrong-size"> {
  const database = await pool();
  const upload = (await database.query<{ size: number }>("SELECT size FROM attachment_uploads WHERE id = $1", [uploadId])).rows[0];
  if (!upload) return "missing";
  if (part >= partCount(upload.size) || bytes.byteLength !== partSize(upload.size, part)) return "wrong-size";
  await database.query("INSERT INTO attachment_upload_parts (upload_id, part, bytes) VALUES ($1, $2, $3) ON CONFLICT (upload_id, part) DO UPDATE SET bytes = EXCLUDED.bytes", [uploadId, part, Buffer.from(bytes)]);
  return "saved";
}

/**
 * Puts the parts together as an attachment. The attachment takes the upload's id, so finishing twice
 * (a retry after a lost answer) adds one file.
 */
export async function finishUpload(uploadId: string): Promise<"added" | "missing" | "incomplete" | FileProblem> {
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    const upload = (
      await client.query<{ owner_type: OwnerType; file_name: string; size: number; customer_can_see: boolean }>("SELECT owner_type, file_name, size, customer_can_see FROM attachment_uploads WHERE id = $1 FOR UPDATE", [uploadId])
    ).rows[0];
    if (!upload) {
      const done = await client.query("SELECT 1 FROM attachments WHERE id = $1", [uploadId]);
      await client.query("COMMIT");
      return done.rowCount ? "added" : "missing";
    }
    const parts = (
      await client.query<{ count: number; size: number; head: Buffer | null }>(
        `SELECT count(*)::int AS count, coalesce(sum(length(bytes)), 0)::int AS size,
           (SELECT substring(bytes FROM 1 FOR 16) FROM attachment_upload_parts WHERE upload_id = $1 AND part = 0) AS head
         FROM attachment_upload_parts WHERE upload_id = $1`,
        [uploadId],
      )
    ).rows[0];
    if (!parts?.head || parts.count !== partCount(upload.size) || parts.size !== upload.size) {
      await client.query("COMMIT");
      return "incomplete";
    }
    const checked = checkFile(upload.file_name, parts.head, upload.size);
    if (typeof checked !== "string") {
      await client.query(
        `INSERT INTO attachments (id, owner_type, owner_id, file_name, kind, content_type, size, bytes, customer_can_see)
         SELECT u.id, u.owner_type, u.owner_id, $2, $3, $4, u.size,
           (SELECT string_agg(p.bytes, ''::bytea ORDER BY p.part) FROM attachment_upload_parts p WHERE p.upload_id = u.id), $5
         FROM attachment_uploads u WHERE u.id = $1`,
        [uploadId, checked.fileName, checked.kind, checked.contentType, upload.customer_can_see && upload.owner_type === "quote" && checked.kind === "image"],
      );
    }
    await client.query("DELETE FROM attachment_uploads WHERE id = $1", [uploadId]);
    await client.query("COMMIT");
    return typeof checked === "string" ? checked : "added";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function removeAttachment(id: string): Promise<AttachmentRow | null> {
  const result = await (await pool()).query<AttachmentRow>(`DELETE FROM attachments WHERE id = $1 RETURNING ${COLUMNS}`, [id]);
  return result.rows[0] ?? null;
}
