import { z } from "zod";

import { apiError, handle, isUuid, itemsSchema, json, ownUploadPath, priceSchema, quoteDetail, readItems, setAgentItems, setAgentNotes, setAgentPrice, setArtwork } from "@/server/agent-api";
import { getQuote } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    notes: z.string().trim().max(1000).nullable().optional(),
    /** The assistant's price. It fills in the owner's approval form; null clears it. */
    price: priceSchema.nullable().optional(),
    /** Replaces the quote's items: send the whole list to add, change or remove a line. */
    items: itemsSchema.optional(),
    /** `artwork` is an address returned by POST /api/uploads; null removes the image. */
    decoration: z.object({ artwork: z.string().max(400).nullable() }).strict().optional(),
    status: z.unknown().optional(),
  })
  .strict();

/** GET /api/quotes/:id: everything about one quote. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(request, async () => {
    const { id } = await params;
    const quote = isUuid(id) ? await getQuote(id) : null;
    return quote === null ? apiError(404, "not_found", "No quote with that id.") : json({ quote: quoteDetail(quote) });
  });
}

/**
 * PATCH /api/quotes/:id: the assistant's notes, items, price and artwork image.
 * The price waits for the owner. Status is not changed here: a person approves and sends every quote.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(request, async () => {
    const { id } = await params;
    const body = patchSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return apiError(400, "bad_request", body.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; "));
    if (body.data.status !== undefined) {
      return apiError(403, "needs_a_person", "A person approves, rejects and sends quotes in the back office. Send price to price the quote, and notes to explain it.");
    }
    const artwork = body.data.decoration?.artwork;
    const { items, price } = body.data;
    if (body.data.notes === undefined && price === undefined && artwork === undefined && items === undefined) {
      return apiError(400, "bad_request", "Send notes, price, items, decoration.artwork, or a mix.");
    }
    const existing = isUuid(id) ? await getQuote(id) : null;
    if (existing === null) return apiError(404, "not_found", "No quote with that id.");
    const artworkPath = typeof artwork === "string" ? await ownUploadPath(artwork) : null;
    if (typeof artwork === "string" && artworkPath === null) {
      return apiError(400, "bad_artwork", "decoration.artwork must be a url returned by POST /api/uploads.");
    }
    if ((price !== undefined || artwork !== undefined || items !== undefined) && existing.status !== "in-progress" && existing.status !== "awaiting-approval") {
      return apiError(409, "already_decided", `This quote is ${existing.status}, so its items, price and artwork can no longer be changed here.`);
    }
    let newPrice = price;
    if (items !== undefined) {
      if (existing.source !== "agent" || existing.status !== "awaiting-approval") {
        return apiError(409, "items_locked", "Items can only be changed on a quote the assistant created that is still waiting for approval.");
      }
      const read = readItems(items, price ?? undefined);
      if (typeof read === "string") return apiError(400, "bad_request", read);
      if (!(await setAgentItems(id, read.lines))) return apiError(409, "already_decided", "This quote was just decided, so its items can no longer be changed here.");
      // The lines now carry their own prices; what is left of `price` is the setup fee and other charges.
      const [only] = read.lines;
      if (price) newPrice = { perPiece: read.lines.length === 1 ? (only?.perPiece ?? undefined) : undefined, setupFee: price.setupFee, otherCharges: price.otherCharges };
    } else if (price) {
      const many = existing.line_items !== null;
      if (many && price.perPiece !== undefined) return apiError(400, "bad_request", "price.perPiece: this quote has several items. Send items with a perPiece on each instead.");
      if (!many && price.perPiece === undefined) return apiError(400, "bad_request", "price.perPiece: a price needs perPiece.");
    }
    if (newPrice !== undefined && !(await setAgentPrice(id, newPrice))) {
      return apiError(409, "already_decided", "This quote was just decided, so its price can no longer be changed here.");
    }
    if (artwork !== undefined && !(await setArtwork(id, artworkPath))) {
      return apiError(409, "already_decided", "This quote was just decided, so its artwork can no longer be changed here.");
    }
    if (body.data.notes !== undefined) await setAgentNotes(id, body.data.notes === "" ? null : body.data.notes);
    const quote = await getQuote(id);
    return quote === null ? apiError(404, "not_found", "No quote with that id.") : json({ quote: quoteDetail(quote) });
  });
}
