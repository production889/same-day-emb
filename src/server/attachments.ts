import "server-only";

import { randomUUID } from "node:crypto";

import type { FileKind } from "@/domain/files";

import { pool } from "./db";

export type OwnerType = "invoice" | "quote" | "customer";
export const OWNER_TYPES: OwnerType[] = ["invoice", "quote", "customer"];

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

export async function getAttachment(id: string): Promise<(AttachmentRow & { bytes: Buffer }) | null> {
  const result = await (await pool()).query<AttachmentRow & { bytes: Buffer }>(`SELECT ${COLUMNS}, bytes FROM attachments WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function removeAttachment(id: string): Promise<AttachmentRow | null> {
  const result = await (await pool()).query<AttachmentRow>(`DELETE FROM attachments WHERE id = $1 RETURNING ${COLUMNS}`, [id]);
  return result.rows[0] ?? null;
}
