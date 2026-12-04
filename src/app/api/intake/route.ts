import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { estimateQuote } from "@/domain/pricing";
import { runIntakeTurn, isContactComplete } from "@/server/ai/intake-agent";
import type { MockupSpec } from "@/server/ai/mockup";
import { claimOwnerNotification, getQuote, listActiveGuidance, releaseOwnerNotification, saveQuote } from "@/server/db";
import { isOwnerEmailConfigured, sendOwnerQuoteEmail } from "@/server/notify";
import { LIMITS, isLimited } from "@/server/rate-limit";
import { siteUrl } from "@/server/site-url";
import { alertOwnerByText } from "@/server/texting";
import { isTwilioConfigured, ownerAlertPhone } from "@/server/twilio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TURNS = 40;
const MAX_MESSAGE_LENGTH = 1000;

const bodySchema = z
  .object({
    conversationId: z.uuid(),
    artworkAttached: z.boolean(),
    mockupShown: z.boolean(),
    itemPhotoAttached: z.boolean(),
    /**
     * What the customer has typed into the site's small contact forms so far: their name at the start,
     * a phone number partway through, and an email at the end. Sent with every turn.
     */
    contact: z
      .object({
        name: z.string().trim().min(1).max(80),
        email: z.email().max(120).optional(),
        phone: z
          .string()
          .trim()
          .max(30)
          .regex(/^\D*(\d\D*){10,15}$/)
          .optional(),
      })
      .optional(),
    messages: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
        }),
      )
      .min(1)
      .max(MAX_TURNS),
  })
  .refine((body) => body.messages.at(-1)?.role === "user", "The last message must be from the customer");

/** Words that will go into the image prompt: letters, digits and basic punctuation only. */
function plainWords(value: string | null): string | null {
  const cleaned = (value ?? "").replace(/[^A-Za-z0-9 ,/&'-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim();
  return cleaned === "" ? null : cleaned;
}

/**
 * Tells the owner once per finished quote, by email and by text (whichever are set up). A failed alert
 * is logged and can be retried by the next turn.
 */
async function alertOwner(conversationId: string): Promise<void> {
  const byText = isTwilioConfigured() && ownerAlertPhone() !== null;
  if (!isOwnerEmailConfigured() && !byText) return;
  try {
    if (!(await claimOwnerNotification(conversationId))) return;
    const quote = await getQuote(conversationId);
    if (quote === null) {
      await releaseOwnerNotification(conversationId);
      return;
    }
    const emailed = isOwnerEmailConfigured() && (await sendOwnerQuoteEmail(quote));
    const texted =
      byText &&
      (await alertOwnerByText(
        `New quote waiting: ${[quote.quantity, quote.garment_color, quote.product].filter(Boolean).join(" ") || "a request"} for ${quote.customer_name ?? "a customer"}. ${siteUrl()}/admin/quotes/${quote.id}`,
      ));
    if (!emailed && !texted) await releaseOwnerNotification(conversationId);
  } catch (error) {
    await releaseOwnerNotification(conversationId).catch(() => undefined);
    console.error("owner alert failed:", error instanceof Error ? error.name : "unknown error");
  }
}

export async function POST(request: NextRequest) {
  let limited: boolean;
  try {
    limited = await isLimited(LIMITS.chatTurn, request.headers);
  } catch (error) {
    console.error("rate limit check failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Sorry, something went wrong on our end. Please try again in a moment." }, { status: 503 });
  }
  if (limited) {
    return NextResponse.json(
      { error: "You're sending messages too quickly. Please wait a minute and try again." },
      { status: 429 },
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const { conversationId, artworkAttached, mockupShown, itemPhotoAttached, messages } = parsed.data;
  const typedContact = parsed.data.contact ?? null;

  try {
    // Owner-approved guidance is optional: the chat still works if it cannot be loaded.
    const guidance = await listActiveGuidance()
      .then((rows) => rows.map((row) => row.guidance))
      .catch(() => []);
    // Contact details already on file for this chat are kept: a customer who comes back through a
    // follow-up link is not asked for them again, and a turn can never blank them out.
    const onFile = await getQuote(conversationId).catch(() => null);
    const name = typedContact?.name ?? onFile?.customer_name ?? null;
    const formContact =
      name === null
        ? null
        : { name, email: typedContact?.email ?? onFile?.customer_email ?? null, phone: typedContact?.phone ?? onFile?.customer_phone ?? null };
    const result = await runIntakeTurn(
      messages,
      {
        artworkAttached,
        mockupShown,
        itemPhotoAttached,
        guidance,
        contactProvided: formContact !== null && isContactComplete(formContact),
        customerName: formContact?.name ?? null,
      },
      formContact,
      conversationId,
    );
    const { brief, productCategory, garmentColor } = result;
    const ownItems = result.garmentSource === "customer-supplied";

    // The rate card prices include a garment, so it does not apply to a customer's own items.
    const estimate = ownItems ? null : estimateQuote({
      category: productCategory,
      decorationMethod: brief.decorationMethod,
      quantity: brief.quantity,
      requestedDate: brief.requestedDate,
    });

    // Enough detail to draw a preview: a garment we know, its color, and where the logo goes.
    const color = plainWords(garmentColor);
    const placement = plainWords(brief.placement);
    let mockupSpec: MockupSpec | null = null;
    if (ownItems) {
      // Their own item: wait for their photo, then draw the logo onto it.
      if (itemPhotoAttached && placement !== null) {
        mockupSpec = { kind: "customer-item", placement, method: brief.decorationMethod };
      }
    } else if (productCategory !== null && productCategory !== "other" && color !== null && placement !== null) {
      mockupSpec = { kind: "our-garment", category: productCategory, color, placement, method: brief.decorationMethod };
    }

    // Every turn is saved, so a chat that stops halfway still leaves a lead.
    try {
      await saveQuote({
        conversationId,
        status: result.complete ? "awaiting-approval" : "in-progress",
        contact: result.contact,
        brief,
        productCategory,
        garmentColor,
        garmentSource: result.garmentSource,
        sizeBreakdown: result.sizeBreakdown,
        transcript: [...messages, { role: "assistant", content: result.reply }],
        estimate,
      });
    } catch (error) {
      console.error("quote save failed:", error instanceof Error ? error.message : "unknown error");
      // A finished request that was not saved must not look finished to the customer.
      if (result.complete) throw new Error("Finished quote could not be saved");
    }

    if (result.complete) await alertOwner(conversationId);

    return NextResponse.json({
      reply: result.reply,
      complete: result.complete,
      needsContact: result.needsContact,
      missingContact: result.needsContact
        ? (["email", "phone"] as const).filter((field) => result.contact[field] === null)
        : [],
      estimate,
      mockupSpec,
    });
  } catch (error) {
    // Logs our own error text, never the customer's messages.
    console.error("intake turn failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json(
      { error: "Sorry, something went wrong on our end. Please try again in a moment." },
      { status: 502 },
    );
  }
}
