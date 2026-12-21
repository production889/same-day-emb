import { after, type NextRequest } from "next/server";

import { dialable } from "@/domain/follow-up";
import { siteUrl } from "@/server/site-url";
import { agentTakesText, attachTextPicturesToQuote, getAgentSession, runAgentForPhone, setAgentOn } from "@/server/sms-agent";
import { contextForPhone, recordIncoming, setOptedOut } from "@/server/sms-db";
import { drawWantedMockups, readTextPictures } from "@/server/text-mockups";
import { alertOwnerByText, copyTextPictures } from "@/server/texting";
import { isTwilioConfigured, isValidTwilioSignature } from "@/server/twilio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Room for the AI's reply and a mockup, both made after Twilio has its answer. */
export const maxDuration = 300;

const MAX_BODY_BYTES = 64_000;
const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "REVOKE"]);
const START_WORDS = new Set(["START", "UNSTOP", "YES", "OPTIN"]);

/** An empty reply: we answer customers from the back office, never automatically. */
const twiml = () => new Response('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', { headers: { "Content-Type": "text/xml" } });

/**
 * Texts that customers send to the shop's number. Twilio posts each one here.
 *
 * Twilio's signature is checked before anything is read. The text is customer data: it is saved and
 * shown to staff, and nothing in it is acted on except STOP and START, which Twilio itself also honours.
 * Pictures are copied from Twilio with the account's login (never from an address in the post).
 * A text the AI quote agent takes (src/server/sms-agent.ts) is answered by it, right after this
 * response, instead of being sent on to the owner.
 * Each Twilio message id is saved once, so a replay is ignored.
 */
export async function POST(request: NextRequest) {
  if (!isTwilioConfigured()) return new Response("Texting is not set up", { status: 503 });
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  const params = new URLSearchParams(raw);
  const signature = request.headers.get("x-twilio-signature");
  // Twilio signs the address it was given in its console, which is the site's public address.
  const signedAt = [`${siteUrl()}/api/twilio/sms`, request.url];
  if (!signedAt.some((url) => isValidTwilioSignature(url, params, signature))) return new Response("Bad signature", { status: 403 });

  const sid = params.get("MessageSid") ?? params.get("SmsSid") ?? "";
  const phone = dialable(params.get("From"));
  if (!/^(SM|MM)[0-9a-zA-Z]{8,64}$/.test(sid) || phone === null) return twiml();
  const body = (params.get("Body") ?? "").replace(/\r/g, "").trim().slice(0, 1600);
  const mediaCount = Math.min(Number(params.get("NumMedia") ?? 0) || 0, 10);

  const word = body.toUpperCase().replace(/[^A-Z]/g, "");
  const optOut = params.get("OptOutType")?.toUpperCase();
  const stopped = optOut === "STOP" || STOP_WORDS.has(word);
  const started = optOut === "START" || START_WORDS.has(word);
  if (stopped) {
    await setOptedOut(phone, true);
    if (await getAgentSession(phone)) await setAgentOn(phone, false, "stop");
  } else if (started) await setOptedOut(phone, false);

  const context = await contextForPhone(phone);
  const fresh = await recordIncoming({ phone, body: body || (mediaCount > 0 ? "" : "(empty text)"), sid, mediaCount, quoteId: context.quoteId, invoiceId: context.invoiceId });
  // The AI quote agent answers new quote requests and the ones it is already handling.
  if (fresh && !stopped && !started && (await agentTakesText(phone, sid, body))) {
    // Twilio gets its answer now; the reply is written and texted right after.
    after(async () => {
      if (mediaCount > 0) {
        const session = await getAgentSession(phone);
        if ((await copyTextPictures(sid)) && session) await attachTextPicturesToQuote(sid, session.quote_id).catch(() => undefined);
        await readTextPictures(sid, session?.quote_id ?? null);
      }
      await runAgentForPhone(phone);
      await drawWantedMockups(phone);
    });
    return twiml();
  }
  // Copy the pictures into Same Day OS so staff see them in the Texts tab.
  if (fresh && mediaCount > 0) await copyTextPictures(sid);
  if (fresh && !stopped && !started) {
    const who = context.name ?? phone;
    const what = body ? `"${body.slice(0, 120)}${body.length > 120 ? "…" : ""}"` : `${mediaCount} picture(s)`;
    await alertOwnerByText(`Text from ${who}: ${what} Reply: ${siteUrl()}/admin/texts?phone=${encodeURIComponent(phone)}`);
  }
  return twiml();
}
