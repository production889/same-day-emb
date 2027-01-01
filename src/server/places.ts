import "server-only";

import type { Address } from "@/domain/address";

/**
 * Address suggestions from Google Places API (New) (docs: developers.google.com/maps/documentation/places/web-service,
 * read 2026-12-28). Used by the billing address fields in the back office.
 *
 * Needs GOOGLE_MAPS_API_KEY, with Places API (New) turned on for it. Without it the fields work as plain text
 * boxes. The key is sent from the server only, because the site's security rules allow no Google script in the
 * page. GOOGLE_PLACES_BASE_URL exists for tests only.
 *
 * Each typing session sends one session token with its suggestion requests and the details request that ends
 * it, so Google bills the session as one lookup.
 */

const TIMEOUT_MS = 8_000;

export interface AddressSuggestion {
  placeId: string;
  /** The street part, e.g. "1141 W Highland Ave". */
  main: string;
  /** The rest, e.g. "San Bernardino, CA, USA". */
  secondary: string;
}

export function isPlacesConfigured(): boolean {
  return Boolean(process.env.GOOGLE_MAPS_API_KEY);
}

const base = () => (process.env.GOOGLE_PLACES_BASE_URL ?? "https://places.googleapis.com").replace(/\/+$/, "");

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const textOf = (value: unknown): string => (value && typeof value === "object" && "text" in value ? str(value.text) : "");

/** Reads Google's autocomplete answer. Suggestions without a place id are dropped. */
export function readSuggestions(body: unknown): AddressSuggestion[] {
  const list = body && typeof body === "object" && "suggestions" in body && Array.isArray(body.suggestions) ? body.suggestions : [];
  const out: AddressSuggestion[] = [];
  for (const item of list) {
    const prediction = item && typeof item === "object" && "placePrediction" in item ? item.placePrediction : null;
    if (!prediction || typeof prediction !== "object") continue;
    const placeId = "placeId" in prediction ? str(prediction.placeId) : "";
    if (placeId === "") continue;
    const structured = "structuredFormat" in prediction && prediction.structuredFormat && typeof prediction.structuredFormat === "object" ? prediction.structuredFormat : null;
    const main = structured && "mainText" in structured ? textOf(structured.mainText) : "";
    const secondary = structured && "secondaryText" in structured ? textOf(structured.secondaryText) : "";
    const whole = "text" in prediction ? textOf(prediction.text) : "";
    out.push({ placeId, main: main || whole, secondary });
  }
  return out;
}

interface Component {
  longText: string;
  shortText: string;
  types: string[];
}

/** Turns Google's address components into the billing address fields. Parts Google doesn't give are null. */
export function readAddressComponents(body: unknown): Address {
  const raw = body && typeof body === "object" && "addressComponents" in body && Array.isArray(body.addressComponents) ? body.addressComponents : [];
  const components: Component[] = raw.map((part: unknown) => {
    const record = part && typeof part === "object" ? (part as Record<string, unknown>) : {};
    return { longText: str(record.longText), shortText: str(record.shortText), types: Array.isArray(record.types) ? record.types.filter((type): type is string => typeof type === "string") : [] };
  });
  const find = (...types: string[]): Component | undefined => {
    for (const type of types) {
      const match = components.find((part) => part.types.includes(type));
      if (match) return match;
    }
    return undefined;
  };
  const orNull = (value: string | undefined): string | null => (value ? value : null);
  const number = find("street_number")?.longText ?? "";
  const street = find("route")?.shortText ?? "";
  const line1 = [number, street].filter(Boolean).join(" ");
  const zip = find("postal_code")?.longText ?? "";
  const zipSuffix = find("postal_code_suffix")?.longText ?? "";
  return {
    line1: orNull(line1),
    line2: orNull(find("subpremise")?.longText),
    city: orNull(find("locality", "postal_town", "sublocality_level_1", "sublocality", "neighborhood")?.longText),
    state: orNull(find("administrative_area_level_1")?.shortText),
    postalCode: orNull(zip && zipSuffix ? `${zip}-${zipSuffix}` : zip),
  };
}

async function call(path: string, init: { method: "GET" | "POST"; fieldMask: string; body?: unknown }): Promise<unknown> {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return null;
  try {
    const response = await fetch(`${base()}${path}`, {
      method: init.method,
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": init.fieldMask },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return await response.json().catch(() => null);
  } catch {
    return null;
  }
}

/** US street addresses that match what was typed. Empty when Google is off, fails or finds nothing. */
export async function suggestAddresses(input: string, sessionToken: string): Promise<AddressSuggestion[]> {
  const body = await call("/v1/places:autocomplete", {
    method: "POST",
    fieldMask: "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat",
    body: { input, sessionToken, includedRegionCodes: ["us"], includedPrimaryTypes: ["street_address", "premise", "subpremise"] },
  });
  return readSuggestions(body).slice(0, 5);
}

/** The address of one suggestion, split into fields. Null when Google is off or fails. */
export async function addressForPlace(placeId: string, sessionToken: string): Promise<Address | null> {
  const body = await call(`/v1/places/${encodeURIComponent(placeId)}?sessionToken=${encodeURIComponent(sessionToken)}`, { method: "GET", fieldMask: "addressComponents" });
  return body === null ? null : readAddressComponents(body);
}
