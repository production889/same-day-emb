import "server-only";

import { randomUUID } from "node:crypto";

import type { FileKind } from "@/domain/files";
import type { QuoteRequest } from "@/domain/quote-request";

import { saveAttachment } from "./attachments";
import { pool } from "./db";
import { alertOwnerQuoteReady } from "./quote-alerts";

export interface RequestFile {
  fileName: string;
  kind: FileKind;
  contentType: string;
  bytes: Uint8Array;
}

/**
 * Saves a quote request form submission as a quote waiting for the owner, attaches its files, and
 * alerts the owner the same way a finished chat does. It sets no price. Returns the new quote's id.
 */
export async function createFormQuote(request: QuoteRequest, files: RequestFile[]): Promise<string> {
  const id = randomUUID();
  await (await pool()).query(
    `INSERT INTO quotes (id, status, source, customer_name, customer_email, customer_phone, company_name,
                         product, product_category, decoration_method, quantity, garment_source, conversation, transcript)
     VALUES ($1, 'awaiting-approval', 'form', $2, $3, $4, $5, $6, $6, $7, $8, $9, $10, '[]'::jsonb)`,
    [
      id,
      request.name,
      request.email,
      request.phone,
      request.business,
      request.service?.label ?? null,
      request.service?.decorationMethod ?? null,
      request.quantity,
      request.garmentSource,
      request.details,
    ],
  );
  for (const file of files) {
    await saveAttachment({ ownerType: "quote", ownerId: id, ...file, customerCanSee: false });
  }
  await alertOwnerQuoteReady(id);
  return id;
}
