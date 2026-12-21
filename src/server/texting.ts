import "server-only";

import { randomUUID } from "node:crypto";

import { dialable } from "@/domain/follow-up";

import { safeFileName, saveUpload, uploadPath } from "./agent-api";
import { siteUrl } from "./site-url";
import { isOptedOut, listMessages, recordOutgoing, saveTextPictures, setOptedOut, type SmsKind } from "./sms-db";
import { TWILIO_UNSUBSCRIBED, TwilioError, downloadTextPictures, isTwilioConfigured, ownerAlertPhone, sendSms } from "./twilio";

/**
 * Texting customers and the owner from the shop's Twilio number.
 *
 * A customer who replied STOP is never texted. Every text to a customer is saved, so the Texts tab shows
 * the whole conversation. Alerts to the owner are not saved there.
 */

export type TextResult = "sent" | "off" | "no-phone" | "opted-out" | "failed";

/** Room for the AI's reply, the products it shows, the starting price and the note about a mockup in one text. Twilio's own limit is 1,600. */
const MAX_BODY = 1550;

/** A picture to send with a text, already checked. */
export interface OutgoingPicture {
  name: string;
  contentType: "image/png" | "image/jpeg";
  bytes: Buffer;
}

export async function textCustomer(text: {
  phone: string | null;
  body: string;
  kind: SmsKind;
  quoteId?: string | null;
  invoiceId?: string | null;
  pictures?: OutgoingPicture[];
  /** The name of the person who wrote it. */
  sentBy?: string | null;
}): Promise<TextResult> {
  if (!isTwilioConfigured()) return "off";
  const phone = dialable(text.phone);
  if (phone === null) return "no-phone";
  if (await isOptedOut(phone)) return "opted-out";
  const body = text.body.replace(/\r/g, "").trim().slice(0, MAX_BODY);
  const pictures = text.pictures ?? [];
  if (body === "" && pictures.length === 0) return "failed";
  // Twilio fetches pictures by address, without a login, so they go where the assistant's uploads go:
  // public, at an address that can't be guessed.
  const paths: string[] = [];
  for (const picture of pictures) {
    const id = randomUUID();
    const fileName = safeFileName(picture.name, picture.contentType);
    await saveUpload(id, fileName, picture.contentType, picture.bytes);
    paths.push(uploadPath(id, fileName));
  }
  const record = { phone, body, kind: text.kind, quoteId: text.quoteId ?? null, invoiceId: text.invoiceId ?? null, pictures: paths, sentBy: text.sentBy ?? null };
  try {
    const sent = await sendSms(
      phone,
      body,
      paths.map((path) => `${siteUrl()}${path}`),
    );
    await recordOutgoing({ ...record, sid: sent.sid, status: sent.status, errorCode: null });
    return "sent";
  } catch (error) {
    const code = error instanceof TwilioError ? error.code : null;
    console.error("text to customer failed:", error instanceof Error ? error.message : "unknown error");
    if (code === TWILIO_UNSUBSCRIBED) {
      await setOptedOut(phone, true).catch(() => {});
      return "opted-out";
    }
    await recordOutgoing({ ...record, sid: null, status: "failed", errorCode: code }).catch(() => {});
    return "failed";
  }
}

export type AssistantTextResult =
  | { ok: true; sid: string; status: string }
  | { ok: false; reason: "off"; missing: string[] }
  | { ok: false; reason: "opted-out" }
  /** Twilio answered and refused. `status` and `code` are Twilio's own. */
  | { ok: false; reason: "rejected"; status: number; code: string | null }
  | { ok: false; reason: "unreachable" };

/**
 * One text from the owner's assistant (POST /api/messages). `to` is already E.164 and `body` already
 * checked. The same rules as every other customer text: never to a number that replied STOP, and every
 * attempt is saved, so the Texts tab shows it. With a quoteId the text is also listed on that quote's page.
 */
export async function textFromAssistant(text: { to: string; body: string; quoteId: string | null }): Promise<AssistantTextResult> {
  if (!isTwilioConfigured()) {
    const missing = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"].filter((name) => !process.env[name]);
    if (dialable(process.env.TWILIO_FROM_NUMBER ?? null) === null) missing.push("TWILIO_FROM_NUMBER");
    return { ok: false, reason: "off", missing };
  }
  if (await isOptedOut(text.to)) return { ok: false, reason: "opted-out" };
  const record = { phone: text.to, body: text.body, kind: "assistant" as const, quoteId: text.quoteId, invoiceId: null };
  try {
    const sent = await sendSms(text.to, text.body);
    await recordOutgoing({ ...record, sid: sent.sid, status: sent.status, errorCode: null });
    return { ok: true, sid: sent.sid, status: sent.status };
  } catch (error) {
    const code = error instanceof TwilioError ? error.code : null;
    console.error("assistant text failed:", error instanceof Error ? error.message : "unknown error");
    if (code === TWILIO_UNSUBSCRIBED) {
      await setOptedOut(text.to, true).catch(() => {});
      return { ok: false, reason: "opted-out" };
    }
    await recordOutgoing({ ...record, sid: null, status: "failed", errorCode: code }).catch(() => {});
    return error instanceof TwilioError ? { ok: false, reason: "rejected", status: error.status, code } : { ok: false, reason: "unreachable" };
  }
}

/** Texts the owner (OWNER_ALERT_PHONE). Best effort: never throws, and a failure is only logged. */
export async function alertOwnerByText(body: string): Promise<boolean> {
  const to = ownerAlertPhone();
  if (to === null || !isTwilioConfigured()) return false;
  try {
    await sendSms(to, body.replace(/\s+/g, " ").trim().slice(0, 320));
    return true;
  } catch (error) {
    console.error("owner text alert failed:", error instanceof Error ? error.message : "unknown error");
    return false;
  }
}

/** "Dana Whitfield" to "Dana". Only a plain first name is used in a greeting. */
export function greetingName(name: string | null): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}][\p{L}'-]{0,29}$/u.test(first) ? first : null;
}

export function hi(name: string | null): string {
  const first = greetingName(name);
  return first ? `Hi ${first},` : "Hi,";
}

/**
 * Copies the pictures on an incoming text from Twilio into Same Day OS. Never throws: if Twilio can't be
 * reached, the text stays marked as not copied and the Texts tab tries again when it is opened.
 */
export async function copyTextPictures(messageSid: string): Promise<boolean> {
  if (!isTwilioConfigured()) return false;
  try {
    await saveTextPictures(messageSid, await downloadTextPictures(messageSid));
    return true;
  } catch (error) {
    // Twilio no longer has the message: nothing to copy, so stop trying.
    if (error instanceof TwilioError && error.status === 404) await saveTextPictures(messageSid, []);
    console.error("could not copy a text's pictures:", error instanceof Error ? error.message : "unknown error");
    return false;
  }
}

/** Copies pictures that weren't copied when the text came in (or came in before this existed). A few at a time. */
export async function copyMissingPictures(phone: string): Promise<void> {
  const missing = (await listMessages(phone)).filter((message) => message.direction === "in" && message.media_count > 0 && message.media_saved_at === null && message.twilio_sid);
  for (const message of missing.slice(-5)) await copyTextPictures(message.twilio_sid ?? "");
}
