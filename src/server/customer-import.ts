import "server-only";

import { randomUUID } from "node:crypto";

import type { FileKind } from "@/domain/files";

import { pool } from "./db";

/**
 * Attaches a file to a customer unless the same file is already there: same name and same contents.
 * That makes an import safe to run again after it was interrupted. Returns false when it was there.
 */
export async function attachOnce(customerId: string, file: { fileName: string; kind: FileKind; contentType: string; bytes: Uint8Array }): Promise<boolean> {
  const result = await (await pool()).query(
    `INSERT INTO attachments (id, owner_type, owner_id, file_name, kind, content_type, size, bytes)
     SELECT $1::uuid, 'customer', $2::uuid, $3::text, $4::text, $5::text, $6::int, $7::bytea
      WHERE NOT EXISTS (
        SELECT 1 FROM attachments
         WHERE owner_type = 'customer' AND owner_id = $2::uuid AND file_name = $3::text AND size = $6::int AND bytes = $7::bytea)`,
    [randomUUID(), customerId, file.fileName, file.kind, file.contentType, file.bytes.byteLength, Buffer.from(file.bytes)],
  );
  return result.rowCount === 1;
}
