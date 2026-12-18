import "server-only";

import { dollarsToCents, isSsImagePath, type BlankSku } from "@/domain/blanks";

/**
 * Reads styles, stock and your prices from S&S Activewear's API v2 (docs: api.ssactivewear.com/V2,
 * read 2026-12-07). Read only: nothing here places or changes an order.
 *
 * Needs SS_ACCOUNT_NUMBER (your S&S account number) and SS_API_KEY (from My Account on ssactivewear.com).
 * They are sent as the username and password of HTTP Basic auth, from the server only. SS_BASE_URL exists
 * for tests only. S&S allows 60 requests a minute. Photos come from www.ssactivewear.com (SS_IMAGE_BASE_URL in
 * tests) and are passed through this site, because the site's security rules allow only its own images.
 */

const TIMEOUT_MS = 15_000;

export function isSsConfigured(): boolean {
  return Boolean(process.env.SS_ACCOUNT_NUMBER && process.env.SS_API_KEY);
}

export type SsFailure = "off" | "bad-login" | "busy" | "failed";

export class SsError extends Error {
  constructor(readonly reason: SsFailure) {
    super(`S&S request failed: ${reason}`);
  }
}

async function get(path: string): Promise<unknown[]> {
  const account = process.env.SS_ACCOUNT_NUMBER;
  const key = process.env.SS_API_KEY;
  if (!account || !key) throw new SsError("off");
  const base = (process.env.SS_BASE_URL ?? "https://api.ssactivewear.com").replace(/\/+$/, "");
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${account}:${key}`).toString("base64")}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new SsError("failed");
  }
  // S&S answers 404 when nothing matches.
  if (response.status === 404) return [];
  if (response.status === 401 || response.status === 403) throw new SsError("bad-login");
  if (response.status === 429) throw new SsError("busy");
  if (!response.ok) throw new SsError("failed");
  const body: unknown = await response.json().catch(() => null);
  return Array.isArray(body) ? body : [];
}

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");

export interface SsStyle {
  styleID: number;
  brandName: string;
  styleName: string;
  title: string;
  /** S&S's path for the style photo, or null. */
  image: string | null;
}

const imagePath = (value: unknown): string | null => {
  const path = str(value).replace(/^\/+/, "");
  return path !== "" && isSsImagePath(path) ? path : null;
};

function toStyle(raw: unknown): SsStyle | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const styleID = Number(record.styleID);
  if (!Number.isInteger(styleID) || styleID <= 0) return null;
  return { styleID, brandName: str(record.brandName), styleName: str(record.styleName), title: str(record.title), image: imagePath(record.styleImage) };
}

/** Styles matching what was typed, such as "5000", "Gildan 5000" or "hoodie". At most 40. */
export async function searchStyles(query: string): Promise<SsStyle[]> {
  const typed = query.trim().slice(0, 80);
  if (typed === "") return [];
  const rows = await get(`/v2/styles/?search=${encodeURIComponent(typed)}`);
  return rows.map(toStyle).filter((style): style is SsStyle => style !== null).slice(0, 40);
}

export async function getStyle(styleID: number): Promise<SsStyle | null> {
  const rows = await get(`/v2/styles/?styleid=${styleID}`);
  return rows.map(toStyle).find((style) => style !== null) ?? null;
}

/** Every color and size of one style, with stock across all warehouses and your price per piece. */
export async function styleSkus(styleID: number): Promise<BlankSku[]> {
  const rows = await get(`/v2/products/?styleid=${styleID}&fields=sku,colorName,sizeName,sizeOrder,qty,customerPrice,colorFrontImage,colorBackImage,colorSwatchImage`);
  return rows.flatMap((raw) => {
    if (typeof raw !== "object" || raw === null) return [];
    const record = raw as Record<string, unknown>;
    const colorName = str(record.colorName);
    const sizeName = str(record.sizeName);
    if (colorName === "" || sizeName === "") return [];
    const qty = Number(record.qty);
    return [{ sku: str(record.sku), colorName, sizeName, sizeOrder: str(record.sizeOrder), qty: Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 0, costCents: dollarsToCents(record.customerPrice), frontImage: imagePath(record.colorFrontImage), backImage: imagePath(record.colorBackImage), swatchImage: imagePath(record.colorSwatchImage) }];
  });
}

/**
 * Fetches one S&S product photo so this site can show it (the site only shows its own images). Only
 * S&S image paths are accepted. Null when the photo can't be had.
 */
export async function fetchSsImage(path: string): Promise<{ contentType: string; bytes: ArrayBuffer } | null> {
  if (!isSsImagePath(path)) return null;
  const base = (process.env.SS_IMAGE_BASE_URL ?? "https://www.ssactivewear.com").replace(/\/+$/, "");
  try {
    const response = await fetch(`${base}/${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "force-cache" });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !/^image\/(jpeg|png)$/.test(contentType.split(";")[0]?.trim() ?? "")) return null;
    const bytes = await response.arrayBuffer();
    return bytes.byteLength > 0 && bytes.byteLength <= 5_000_000 ? { contentType: contentType.split(";")[0]?.trim() ?? "image/jpeg", bytes } : null;
  } catch {
    return null;
  }
}
