import "server-only";

/**
 * Lob print-and-mail API: US address checks and postcards. Written from Lob's public OpenAPI description
 * (github.com/lob/lob-openapi, read 2026-12-21).
 *
 * Needs LOB_API_KEY. A key starting "test_" is Lob's test mode: postcards are rendered for proofs but never
 * printed or mailed, nothing is charged, and address checks return empty answers (they "never verify
 * addresses" in test mode). Only a "live_" key mails anything.
 */

const TIMEOUT_MS = 30_000;
const base = () => (process.env.LOB_BASE_URL ?? "https://api.lob.com").replace(/\/+$/, "");

export type LobMode = "test" | "live";

/** "test" or "live" from the key's prefix, or null when there is no usable key. */
export function lobMode(): LobMode | null {
  const key = process.env.LOB_API_KEY ?? "";
  if (/^test_[A-Za-z0-9]{8,}$/.test(key)) return "test";
  if (/^live_[A-Za-z0-9]{8,}$/.test(key)) return "live";
  return null;
}

function authHeader(): string {
  return `Basic ${Buffer.from(`${process.env.LOB_API_KEY ?? ""}:`).toString("base64")}`;
}

/** A Lob error. `definite` means Lob refused the request, so nothing was created. */
export class LobError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly definite: boolean,
  ) {
    super(message);
    this.name = "LobError";
  }
}

async function post<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${base()}${path}`, {
      method: "POST",
      headers: { Authorization: authHeader(), "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new LobError("Lob could not be reached", null, false);
  }
  if (!response.ok) {
    const detail = await response
      .json()
      .then((data: { error?: { message?: unknown } }) => (typeof data.error?.message === "string" ? data.error.message.slice(0, 200) : ""))
      .catch(() => "");
    // 4xx other than 408 and 429 is a refusal; anything else may or may not have gone through.
    const definite = response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429;
    throw new LobError(`Lob answered ${response.status}${detail ? `: ${detail}` : ""}`, response.status, definite);
  }
  return (await response.json()) as T;
}

export interface UsAddress {
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  zip: string;
}

export interface VerifiedAddress {
  /** Lob's verdict, or null when Lob gave none (always so in test mode). */
  deliverability: "deliverable" | "deliverable_unnecessary_unit" | "deliverable_incorrect_unit" | "deliverable_missing_unit" | "undeliverable" | null;
  primaryLine: string | null;
  secondaryLine: string | null;
  zip: string | null;
}

const DELIVERABILITY = new Set(["deliverable", "deliverable_unnecessary_unit", "deliverable_incorrect_unit", "deliverable_missing_unit", "undeliverable"]);

export async function verifyUsAddress(address: UsAddress): Promise<VerifiedAddress> {
  const data = await post<{ deliverability?: unknown; primary_line?: unknown; secondary_line?: unknown; components?: { zip_code?: unknown } }>("/v1/us_verifications", {
    primary_line: address.line1,
    ...(address.line2 ? { secondary_line: address.line2 } : {}),
    city: address.city,
    state: address.state,
    zip_code: address.zip,
  });
  const text = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 200) : null);
  return {
    deliverability: typeof data.deliverability === "string" && DELIVERABILITY.has(data.deliverability) ? (data.deliverability as VerifiedAddress["deliverability"]) : null,
    primaryLine: text(data.primary_line),
    secondaryLine: text(data.secondary_line),
    zip: text(data.components?.zip_code),
  };
}

export interface LobRecipient extends UsAddress {
  name: string | null;
  company: string | null;
}

export interface CreatedPostcard {
  id: string;
  url: string | null;
  expectedDeliveryDate: string | null;
}

/**
 * Creates one 4x6 First Class marketing postcard from saved templates. The idempotency key makes a retry
 * within 24 hours return the same postcard instead of a second one.
 */
export async function createPostcard(postcard: {
  to: LobRecipient;
  from: LobRecipient;
  frontTemplateId: string;
  backTemplateId: string;
  mergeVariables: Record<string, string>;
  idempotencyKey: string;
  description: string;
  metadata: Record<string, string>;
}): Promise<CreatedPostcard> {
  const address = (recipient: LobRecipient) => ({
    ...(recipient.name ? { name: recipient.name } : {}),
    ...(recipient.company ? { company: recipient.company } : {}),
    address_line1: recipient.line1,
    ...(recipient.line2 ? { address_line2: recipient.line2 } : {}),
    address_city: recipient.city,
    address_state: recipient.state,
    address_zip: recipient.zip,
    address_country: "US",
  });
  const data = await post<{ id?: unknown; url?: unknown; expected_delivery_date?: unknown }>(
    "/v1/postcards",
    {
      description: postcard.description.slice(0, 255),
      to: address(postcard.to),
      from: address(postcard.from),
      front: postcard.frontTemplateId,
      back: postcard.backTemplateId,
      size: "4x6",
      mail_type: "usps_first_class",
      use_type: "marketing",
      merge_variables: postcard.mergeVariables,
      metadata: postcard.metadata,
    },
    { "Idempotency-Key": postcard.idempotencyKey.slice(0, 256) },
  );
  if (typeof data.id !== "string" || !/^psc_[A-Za-z0-9]+$/.test(data.id)) throw new LobError("Lob's answer had no postcard id", null, false);
  return {
    id: data.id,
    url: typeof data.url === "string" && data.url.startsWith("https://") ? data.url.slice(0, 2000) : null,
    expectedDeliveryDate: typeof data.expected_delivery_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.expected_delivery_date) ? data.expected_delivery_date : null,
  };
}

/** Lob template ids look like "tmpl_..." */
export function isTemplateId(value: string | null): value is string {
  return value !== null && /^tmpl_[A-Za-z0-9]{4,60}$/.test(value);
}
