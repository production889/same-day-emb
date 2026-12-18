import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { dialable } from "@/domain/follow-up";

/**
 * Texts through Twilio's REST API (docs: twilio.com/docs/messaging/api/message-resource, read 2026-12-04).
 *
 * Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER (the shop's approved toll-free
 * number). Without them, nothing is texted and the back office says so. TWILIO_BASE_URL exists for tests
 * only.
 */

const TIMEOUT_MS = 15_000;
/** Twilio's error for a number that has replied STOP. */
export const TWILIO_UNSUBSCRIBED = "21610";

export function isTwilioConfigured(): boolean {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && dialable(process.env.TWILIO_FROM_NUMBER ?? null));
}

/** The shop's texting number, for display. */
export function shopTextNumber(): string | null {
  return dialable(process.env.TWILIO_FROM_NUMBER ?? null);
}

/** The owner's mobile for alerts (OWNER_ALERT_PHONE). Null when not set. */
export function ownerAlertPhone(): string | null {
  return dialable(process.env.OWNER_ALERT_PHONE ?? null);
}

export class TwilioError extends Error {
  constructor(
    readonly status: number,
    /** Twilio's numeric error code as text, such as "21610". Never the message, which can repeat the request. */
    readonly code: string | null,
  ) {
    super(`Twilio request failed with status ${status}${code ? ` (${code})` : ""}`);
  }
}

export interface SentText {
  sid: string;
  status: string;
}

/**
 * Sends one text. `to` must already be in E.164 form (+1...). `mediaUrls` are public addresses of pictures:
 * Twilio fetches them itself and sends the text as an MMS (up to 10 pictures, 5 MB in all).
 */
export async function sendSms(to: string, body: string, mediaUrls: string[] = []): Promise<SentText> {
  const sid = process.env.TWILIO_ACCOUNT_SID ?? "";
  const token = process.env.TWILIO_AUTH_TOKEN ?? "";
  const from = dialable(process.env.TWILIO_FROM_NUMBER ?? null);
  if (!sid || !token || !from) throw new Error("Twilio is not set up");
  if (!/^AC[0-9a-zA-Z]{8,64}$/.test(sid)) throw new Error("TWILIO_ACCOUNT_SID does not look right");
  const base = process.env.TWILIO_BASE_URL ?? "https://api.twilio.com";
  const form = new URLSearchParams({ To: to, From: from });
  if (body !== "" || mediaUrls.length === 0) form.set("Body", body);
  for (const url of mediaUrls) form.append("MediaUrl", url);
  const response = await fetch(`${base}/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    const code = await response.json().then(
      (data: { code?: unknown }) => (data.code === undefined || data.code === null ? null : String(data.code)),
      () => null,
    );
    throw new TwilioError(response.status, code);
  }
  const data = (await response.json()) as { sid?: string; status?: string };
  if (!data.sid) throw new Error("Twilio response had no message id");
  return { sid: data.sid, status: data.status ?? "queued" };
}

/**
 * Checks Twilio's signature on an incoming text, as twilio.com/docs/usage/security describes for a
 * form POST: the full URL Twilio called, then each parameter name and value in sorted order, signed
 * with HMAC-SHA1 using the Auth Token, base64-encoded, compared with X-Twilio-Signature.
 */
export function isValidTwilioSignature(url: string, params: URLSearchParams, signature: string | null): boolean {
  const token = process.env.TWILIO_AUTH_TOKEN ?? "";
  if (!token || !signature) return false;
  const names = [...new Set(params.keys())].sort();
  let data = url;
  for (const name of names) for (const value of params.getAll(name)) data += name + value;
  const expected = Buffer.from(createHmac("sha1", token).update(data, "utf8").digest("base64"));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Picture types kept from customers' texts. Anything else (video, contact cards) stays in Twilio. */
export const TEXT_PICTURE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

export interface TextPicture {
  mediaSid: string;
  contentType: string;
  bytes: Uint8Array;
}

/**
 * Downloads the pictures on one incoming text from Twilio (twilio.com/docs/messaging/api/media-resource,
 * read 2026-12-07): lists the message's media, then fetches each file with the account's login. Only
 * pictures under 5 MB are returned. Throws when Twilio can't be reached, so the caller can try later.
 */
export async function downloadTextPictures(messageSid: string): Promise<TextPicture[]> {
  const sid = process.env.TWILIO_ACCOUNT_SID ?? "";
  const token = process.env.TWILIO_AUTH_TOKEN ?? "";
  if (!sid || !token) throw new Error("Twilio is not set up");
  if (!/^AC[0-9a-zA-Z]{8,64}$/.test(sid) || !/^(MM|SM)[0-9a-zA-Z]{8,64}$/.test(messageSid)) throw new Error("Invalid Twilio id");
  const base = (process.env.TWILIO_BASE_URL ?? "https://api.twilio.com").replace(/\/+$/, "");
  const auth = { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` };
  const listed = await fetch(`${base}/2010-04-01/Accounts/${sid}/Messages/${messageSid}/Media.json`, { headers: auth, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!listed.ok) throw new TwilioError(listed.status, null);
  const list = ((await listed.json()) as { media_list?: Array<{ sid?: unknown; content_type?: unknown }> }).media_list ?? [];
  const pictures: TextPicture[] = [];
  for (const media of list.slice(0, 10)) {
    const mediaSid = typeof media.sid === "string" && /^ME[0-9a-zA-Z]{8,64}$/.test(media.sid) ? media.sid : null;
    const listedType = typeof media.content_type === "string" ? media.content_type.toLowerCase() : "";
    if (mediaSid === null || !TEXT_PICTURE_TYPES.has(listedType)) continue;
    // Twilio answers with a redirect to the file; fetch drops the login when it leaves Twilio's host.
    const file = await fetch(`${base}/2010-04-01/Accounts/${sid}/Messages/${messageSid}/Media/${mediaSid}`, { headers: auth, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!file.ok) throw new TwilioError(file.status, null);
    const contentType = (file.headers.get("content-type") ?? listedType).split(";")[0]?.trim().toLowerCase() ?? "";
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!TEXT_PICTURE_TYPES.has(contentType) || bytes.byteLength === 0 || bytes.byteLength > MAX_PICTURE_BYTES) continue;
    pictures.push({ mediaSid, contentType, bytes });
  }
  return pictures;
}
