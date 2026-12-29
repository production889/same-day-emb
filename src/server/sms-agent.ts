import "server-only";

import { randomUUID } from "node:crypto";

import { estimateQuote, priceTextToSend } from "@/domain/pricing";
import { MAX_PRODUCT_PICTURES, isPricedByRateCard, pickedProduct, productName, productsText, productsToShow, shownMark } from "@/domain/products";
import type { ProjectBrief } from "@/domain/project";
import { MOCKUP_COMING, planMockups, type MockupItem, type TextedPicture } from "@/domain/text-mockups";

import { isContactComplete, runIntakeTurn, type ChatTurn } from "./ai/intake-agent";
import { getQuote, listActiveGuidance, pool, saveQuote } from "./db";
import { findProduct, productPhoto, type SsProduct } from "./products";
import { alertOwnerQuoteReady } from "./quote-alerts";
import { siteUrl } from "./site-url";
import { listMessages, type SmsRow } from "./sms-db";
import { askForMockups, listDoneMockups, listTextedPictures } from "./text-mockups";
import { alertOwnerByText, textCustomer, type OutgoingPicture } from "./texting";

/**
 * The AI quote agent on the shop's text line. A customer texts the shop's number (the website's "Text us
 * for an instant quote" button pre-fills a message), and the same intake agent as the website chat
 * collects the order details by text. The model never states a price: code adds a starting price from the
 * price rules. The owner watches in the Texts tab, and the AI stops for that customer as soon as the owner replies there.
 *
 * When the AI answers: a number with no earlier texts, or a text that mentions a quote, starts a new
 * request. It keeps answering that number until the request is finished, the owner pauses it, or a limit
 * is reached. After that, texts go to the owner as usual.
 */

/** The longest conversation the AI handles before handing it to a person. */
const MAX_TURNS = 40;
/** AI replies per number per day, and across the shop per day. */
const PER_PHONE_PER_DAY = 60;
const ALL_PER_DAY = 1000;
const DISCLOSURE = "Hi! This is the Same Day Embroidery AI assistant. A real person reviews every quote. Reply STOP to opt out.";

export interface AgentSession {
  phone: string;
  quote_id: string;
  started_at: string;
  first_message_id: string;
  ai_on: boolean;
  paused_reason: string | null;
}

export async function getAgentSession(phone: string): Promise<AgentSession | null> {
  const result = await (await pool()).query<AgentSession>(
    "SELECT phone, quote_id, started_at::text, first_message_id::text, ai_on, paused_reason FROM sms_agent_sessions WHERE phone = $1",
    [phone],
  );
  return result.rows[0] ?? null;
}

/** True while the session's request is still being collected. A finished, approved or rejected one is closed. */
async function isOpen(session: AgentSession): Promise<boolean> {
  const quote = await getQuote(session.quote_id);
  return quote !== null && quote.status === "in-progress";
}

/** The AI's state for one number, for the Texts tab. */
export async function agentStatus(phone: string): Promise<"answering" | "paused" | "finished" | "none"> {
  const session = await getAgentSession(phone);
  if (session === null) return "none";
  if (!(await isOpen(session))) return "finished";
  return session.ai_on ? "answering" : "paused";
}

export async function setAgentOn(phone: string, on: boolean, reason: string | null): Promise<void> {
  await (await pool()).query("UPDATE sms_agent_sessions SET ai_on = $2, paused_reason = $3, busy_until = NULL WHERE phone = $1", [phone, on, on ? null : reason]);
}

/**
 * Starts a fresh request for this number, from its next text on. Used by the owner's "Let the AI take a
 * new quote" button.
 */
export async function startAgentSession(phone: string, fromMessageId: number | null): Promise<string> {
  const quoteId = randomUUID();
  const database = await pool();
  const first = fromMessageId ?? Number((await database.query<{ next: string }>("SELECT coalesce(max(id), 0) + 1 AS next FROM sms_messages")).rows[0]?.next ?? 1);
  await saveQuote({
    conversationId: quoteId,
    status: "in-progress",
    contact: { name: null, email: null, phone },
    brief: emptyBrief(),
    productCategory: null,
    garmentColor: null,
    garmentSource: null,
    sizeBreakdown: null,
    transcript: [],
    estimate: null,
  });
  await database.query("UPDATE quotes SET source = 'text' WHERE id = $1", [quoteId]);
  await database.query(
    `INSERT INTO sms_agent_sessions (phone, quote_id, first_message_id) VALUES ($1, $2, $3)
     ON CONFLICT (phone) DO UPDATE SET quote_id = excluded.quote_id, first_message_id = excluded.first_message_id, started_at = now(), ai_on = true, paused_reason = NULL, busy_until = NULL,
       mockup_wanted = NULL, mockups_done = '[]'::jsonb, products_shown = '[]'::jsonb`,
    [phone, quoteId, first],
  );
  return quoteId;
}

function emptyBrief(): ProjectBrief {
  return {
    source: "ai-intake-agent",
    status: "needs-information",
    description: "Text message quote request",
    serviceType: null,
    product: null,
    quantity: null,
    decorationMethod: null,
    artwork: null,
    placement: null,
    requestedDate: null,
    requestedTimeOfDay: null,
    destinationZip: null,
    fulfilment: null,
    budgetNote: null,
    specialRequirements: null,
  };
}

/**
 * Called for each new incoming text (not STOP or START). Decides whether the AI answers it, starting a
 * request when the number is new or the text asks for a quote. Returns true when the AI will answer.
 */
export async function agentTakesText(phone: string, messageSid: string, body: string): Promise<boolean> {
  const database = await pool();
  const row = (await database.query<{ id: string }>("SELECT id::text FROM sms_messages WHERE twilio_sid = $1", [messageSid])).rows[0];
  if (!row) return false;
  const session = await getAgentSession(phone);
  if (session !== null && (await isOpen(session))) return session.ai_on;
  const earlier = (await database.query<{ n: number }>("SELECT count(*)::int AS n FROM sms_messages WHERE phone = $1 AND id < $2", [phone, row.id])).rows[0]?.n ?? 0;
  if (earlier > 0 && !/\bquotes?\b/i.test(body)) return false;
  await startAgentSession(phone, Number(row.id));
  await alertOwnerByText(`New text quote from ${phone}. The AI is answering. Watch or take over: ${siteUrl()}/admin/texts?phone=${encodeURIComponent(phone)}`).catch(() => false);
  return true;
}

/** Claims the number so one reply is written at a time. False when another reply is being written. */
async function claim(phone: string): Promise<boolean> {
  const result = await (await pool()).query(
    "UPDATE sms_agent_sessions SET busy_until = now() + interval '150 seconds' WHERE phone = $1 AND ai_on AND (busy_until IS NULL OR busy_until < now())",
    [phone],
  );
  return result.rowCount === 1;
}

async function release(phone: string): Promise<void> {
  await (await pool()).query("UPDATE sms_agent_sessions SET busy_until = NULL WHERE phone = $1", [phone]);
}

async function overLimit(phone: string): Promise<boolean> {
  const result = await (await pool()).query<{ mine: number; all: number }>(
    `SELECT count(*) FILTER (WHERE phone = $1)::int AS mine, count(*)::int AS all
       FROM sms_messages WHERE kind = 'ai-reply' AND created_at > now() - interval '1 day'`,
    [phone],
  );
  const counts = result.rows[0];
  return (counts?.mine ?? 0) >= PER_PHONE_PER_DAY || (counts?.all ?? 0) >= ALL_PER_DAY;
}

/** The conversation as the AI sees it: the customer's texts and the shop's replies since the request began. */
function toHistory(messages: SmsRow[], pictures: ReadonlyArray<TextedPicture & { messageSid: string }>): ChatTurn[] {
  return messages
    .filter((message) => message.direction === "in" || message.status !== "failed")
    .map((message) => {
      if (message.direction === "out") return { role: "assistant" as const, content: message.body || "(sent a picture)" };
      const kinds = new Set(pictures.filter((picture) => picture.messageSid === message.twilio_sid).map((picture) => picture.kind));
      const shown = [kinds.has("logo") ? "their logo" : null, kinds.has("item") ? "a photo of their item" : null].filter(Boolean).join(" and ");
      const picture = message.media_count === 0 ? "" : shown === "" ? "(texted a picture)" : `(texted ${shown})`;
      return { role: "user" as const, content: [message.body, picture].filter(Boolean).join(" ").slice(0, 1000) || "(empty text)" };
    });
}

/** How long a reply waits for the pictures on a text to be copied and looked at. */
const PICTURE_WAIT_MS = 45_000;

/**
 * The texts since the request began, once the pictures on them are ready, with a mockup that went out after
 * a customer's unanswered text moved before it: a mockup does not answer what they said.
 */
async function readyMessages(phone: string, firstMessageId: string): Promise<SmsRow[]> {
  let messages: SmsRow[] = [];
  for (const started = Date.now(); Date.now() - started < PICTURE_WAIT_MS; await new Promise((resolve) => setTimeout(resolve, 1_000))) {
    messages = (await listMessages(phone)).filter((message) => Number(message.id) >= Number(firstMessageId));
    const waiting = messages.some(
      (message) => message.direction === "in" && message.media_count > 0 && message.media_read_at === null && Date.now() - new Date(message.created_at).getTime() < PICTURE_WAIT_MS,
    );
    if (!waiting) break;
  }
  const answered = messages.findLastIndex((message) => message.direction === "out" && message.kind !== "ai-mockup");
  const since = messages.slice(answered + 1);
  return [...messages.slice(0, answered + 1), ...since.filter((message) => message.direction === "out"), ...since.filter((message) => message.direction === "in")];
}

/** How long a reply waits for S&S. Past this it goes out without product pictures, and they are tried again next time. */
const PRODUCT_WAIT_MS = 12_000;

/** Pictures of the S&S products that fit the order and haven't been sent yet. Never throws. */
async function productPictures(phone: string, items: readonly MockupItem[]): Promise<{ found: SsProduct[]; pictures: OutgoingPicture[] }> {
  const none = { found: [], pictures: [] };
  const look = async () => {
    const row = (await (await pool()).query<{ products_shown: string[] }>("SELECT products_shown FROM sms_agent_sessions WHERE phone = $1", [phone])).rows[0];
    const shown = row?.products_shown ?? [];
    const products = (await Promise.all(productsToShow(items).map(findProduct))).flatMap((product) => product ?? []).filter((product) => !shown.includes(shownMark(product)));
    if (products.length === 0 || shown.length + products.length > MAX_PRODUCT_PICTURES) return none;
    const photos = await Promise.all(products.map((product) => productPhoto(product.frontImage)));
    const ready = products.flatMap((product, index) => {
      const photo = photos[index];
      return photo ? [{ product, picture: { name: `${product.key}.${photo.contentType === "image/png" ? "png" : "jpg"}`, ...photo } }] : [];
    });
    return { found: ready.map(({ product }) => product), pictures: ready.map(({ picture }) => picture) };
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([look(), new Promise<typeof none>((resolve) => (timer = setTimeout(() => resolve(none), PRODUCT_WAIT_MS)))]);
  } catch (error) {
    console.error("could not get product pictures:", error instanceof Error ? error.message : "unknown error");
    return none;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Answers the customer's latest texts, if the AI is on for this number. Safe to call more than once: a
 * number being answered is skipped, and texts that arrive while a reply is written are answered after.
 */
export async function runAgentForPhone(phone: string): Promise<void> {
  if (!(await claim(phone))) return;
  try {
    for (let round = 0; round < 3; round += 1) {
      const session = await getAgentSession(phone);
      if (session === null || !session.ai_on || !(await isOpen(session))) return;
      const messages = await readyMessages(phone, session.first_message_id);
      const last = messages.at(-1);
      if (!last || last.direction !== "in") return;

      if (messages.length > MAX_TURNS || (await overLimit(phone))) {
        await setAgentOn(phone, false, "limit");
        await alertOwnerByText(`The AI stopped answering ${phone} (long conversation). Please take over: ${siteUrl()}/admin/texts?phone=${encodeURIComponent(phone)}`).catch(() => false);
        return;
      }

      const quote = await getQuote(session.quote_id);
      const guidance = await listActiveGuidance()
        .then((rows) => rows.map((row) => row.guidance))
        .catch(() => []);
      const known = { name: quote?.customer_name ?? null, email: quote?.customer_email ?? null, phone };
      const pictures = await listTextedPictures(phone, session.first_message_id);
      const history = toHistory(messages, pictures);
      const result = await runIntakeTurn(
        history,
        {
          channel: "sms",
          // A picture that couldn't be looked at still counts as artwork, as it did before pictures were read.
          artworkAttached: pictures.some((picture) => picture.kind !== "item") || messages.some((message) => message.media_count > 0 && message.direction === "in" && message.media_ids.length === 0),
          mockupShown: messages.some((message) => message.kind === "ai-mockup" && message.sent_media.length > 0),
          itemPhotoAttached: pictures.some((picture) => picture.kind === "item"),
          guidance,
          contactProvided: isContactComplete(known),
          customerName: known.name,
        },
        known,
        session.quote_id,
      );

      // The owner may have taken over while the reply was being written.
      const now = await getAgentSession(phone);
      if (now === null || !now.ai_on || now.quote_id !== session.quote_id) return;

      const ownItems = result.garmentSource === "customer-supplied";
      const picks = ownItems ? [] : result.mockupItems.flatMap((item) => pickedProduct(item) ?? []);
      const estimate = estimateQuote({
        category: result.productCategory,
        decorationMethod: result.brief.decorationMethod,
        quantity: result.brief.quantity,
        requestedDate: result.brief.requestedDate,
        ownItems,
        ownItemKind: result.ownItemKind,
        designSpot: result.designSpot,
      designKind: result.designKind,
      stolePlacements: result.ownItemKind === "stole" ? result.stolePlacements : null,
        forCompany: result.forCompany,
        // The rate card is for one style of each kind, so another one they picked is priced by the owner.
        needsPersonPrice: result.needsPersonPrice || picks.some((product) => !isPricedByRateCard(product)),
      });
      // The model never writes a price. Code adds the starting price from the owner's price rules.
      const price = priceTextToSend(estimate, result.designSpot, history);
      const firstReply = !messages.some((message) => message.direction === "out");
      const answer = firstReply ? `${DISCLOSURE} ${result.reply}` : result.reply;
      const mockups = planMockups({
        items: result.mockupItems,
        ownItems,
        pictures,
        done: await listDoneMockups(phone),
      });
      // A finished request needs no more choosing.
      const products = result.garmentSource === "we-supply" && !result.complete ? await productPictures(phone, result.mockupItems) : { found: [], pictures: [] };
      const write = (withProducts: boolean) =>
        [answer, withProducts ? productsText(products.found) : null, mockups.length > 0 ? MOCKUP_COMING : null, price].filter((part) => part !== null).join("\n\n");
      const picked = [...new Set(picks.map(productName))].filter((name) => !(result.brief.product ?? "").toLowerCase().includes(name.toLowerCase()));
      const product = picked.length === 0 ? result.brief.product : [result.brief.product, `(${picked.join(", ")})`].filter(Boolean).join(" ").slice(0, 80);

      // The owner may have taken over while the product pictures were being fetched.
      const still = await getAgentSession(phone);
      if (still === null || !still.ai_on || still.quote_id !== session.quote_id) return;

      const save = async (text: string) => {
        await saveQuote({
          conversationId: session.quote_id,
          status: result.complete ? "awaiting-approval" : "in-progress",
          contact: result.contact,
          brief: { ...result.brief, product },
          productCategory: result.productCategory,
          garmentColor: result.garmentColor,
          garmentSource: result.garmentSource,
          sizeBreakdown: result.sizeBreakdown,
          transcript: [...history, { role: "assistant", content: text }],
          estimate,
        });
        await (await pool()).query("UPDATE quotes SET source = 'text' WHERE id = $1", [session.quote_id]);
      };
      const reply = write(products.found.length > 0);
      await save(reply);
      let sent = await textCustomer({ phone, body: reply, kind: "ai-reply", quoteId: session.quote_id, pictures: products.pictures });
      if (sent === "sent" && products.found.length > 0) {
        await (await pool()).query("UPDATE sms_agent_sessions SET products_shown = products_shown || $3::jsonb WHERE phone = $1 AND quote_id = $2", [phone, session.quote_id, JSON.stringify(products.found.map(shownMark))]);
      } else if (sent === "failed" && products.found.length > 0) {
        // A problem with the pictures must not cost the customer their answer.
        await save(write(false));
        sent = await textCustomer({ phone, body: write(false), kind: "ai-reply", quoteId: session.quote_id });
      }
      // Drawn after this reply, by drawWantedMockups.
      if (mockups.length > 0 && sent === "sent") await askForMockups(phone, session.quote_id, mockups);
      if (result.complete) {
        await alertOwnerQuoteReady(session.quote_id);
        return;
      }
    }
  } catch (error) {
    console.error("text agent turn failed:", error instanceof Error ? error.message : "unknown error");
    await alertOwnerByText(`The AI couldn't answer ${phone} just now. Please check: ${siteUrl()}/admin/texts?phone=${encodeURIComponent(phone)}`).catch(() => false);
  } finally {
    await release(phone).catch(() => undefined);
  }
}

/** Puts the pictures from one text on the request's Files, so the logo is with the quote. */
export async function attachTextPicturesToQuote(messageSid: string, quoteId: string): Promise<void> {
  await (await pool()).query(
    `INSERT INTO attachments (id, owner_type, owner_id, file_name, kind, content_type, size, bytes)
     SELECT gen_random_uuid(), 'quote', $2, 'texted-' || m.media_sid || CASE m.content_type WHEN 'image/png' THEN '.png' WHEN 'image/gif' THEN '.gif' WHEN 'image/webp' THEN '.webp' ELSE '.jpg' END,
            'image', m.content_type, octet_length(m.bytes), m.bytes
       FROM sms_media m
      WHERE m.message_sid = $1
        AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.owner_type = 'quote' AND a.owner_id = $2 AND a.file_name LIKE 'texted-' || m.media_sid || '.%')`,
    [messageSid, quoteId],
  );
}
