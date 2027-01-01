import "server-only";

import { landing, site } from "@/config/site";
import { defaultLook, readStoredLook, type InvoiceLook } from "@/domain/invoice-look";

import { pool } from "./db";

export interface InvoiceSettings {
  look: InvoiceLook;
  /** When the look or logo last changed: added to the logo's address so browsers fetch the new one. */
  version: string;
  hasLogo: boolean;
}

export interface StoredLogo {
  bytes: Buffer;
  type: "image/png" | "image/jpeg";
}

/** The look before the owner customizes anything: the details this site already has. */
export const fallbackLook = (): InvoiceLook => defaultLook({ name: site.parent, phone: landing.textNumber, address: site.headquarters });

export async function getInvoiceSettings(): Promise<InvoiceSettings> {
  const result = await (await pool()).query<{ look: unknown; updated_at: Date; has_logo: boolean }>(
    "SELECT look, updated_at, logo IS NOT NULL AS has_logo FROM invoice_settings WHERE id",
  );
  const row = result.rows[0];
  return {
    look: readStoredLook(row?.look ?? {}, fallbackLook()),
    version: row ? String(new Date(row.updated_at).getTime()) : "0",
    hasLogo: row?.has_logo ?? false,
  };
}

export async function getInvoiceLogo(): Promise<StoredLogo | null> {
  const result = await (await pool()).query<{ logo: Buffer | null; logo_type: string | null }>("SELECT logo, logo_type FROM invoice_settings WHERE id");
  const row = result.rows[0];
  if (!row?.logo || (row.logo_type !== "image/png" && row.logo_type !== "image/jpeg")) return null;
  return { bytes: row.logo, type: row.logo_type };
}

export async function saveInvoiceLook(look: InvoiceLook): Promise<void> {
  await (await pool()).query(
    `INSERT INTO invoice_settings (id, look, updated_at) VALUES (true, $1::jsonb, now())
     ON CONFLICT (id) DO UPDATE SET look = EXCLUDED.look, updated_at = now()`,
    [JSON.stringify(look)],
  );
}

/** Stores the logo, already checked to be a PNG or JPEG under the size limit; null takes it off. */
export async function saveInvoiceLogo(logo: StoredLogo | null): Promise<void> {
  await (await pool()).query(
    `INSERT INTO invoice_settings (id, logo, logo_type, updated_at) VALUES (true, $1, $2, now())
     ON CONFLICT (id) DO UPDATE SET logo = EXCLUDED.logo, logo_type = EXCLUDED.logo_type, updated_at = now()`,
    [logo?.bytes ?? null, logo?.type ?? null],
  );
}

/** The logo's address for an <img>, or null when none is uploaded. */
export function invoiceLogoUrl(settings: InvoiceSettings): string | null {
  return settings.hasLogo ? `/invoice-logo?v=${settings.version}` : null;
}
