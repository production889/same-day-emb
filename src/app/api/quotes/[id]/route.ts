import { z } from "zod";

import { apiError, handle, isUuid, json, priceSchema, quoteDetail, setAgentNotes, setAgentPrice } from "@/server/agent-api";
import { getQuote } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    notes: z.string().trim().max(1000).nullable().optional(),
    /** The assistant's price. It fills in the owner's approval form; null clears it. */
    price: priceSchema.nullable().optional(),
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
 * PATCH /api/quotes/:id: the assistant's notes and price.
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
    if (body.data.notes === undefined && body.data.price === undefined) return apiError(400, "bad_request", "Send notes, price, or both.");
    const existing = isUuid(id) ? await getQuote(id) : null;
    if (existing === null) return apiError(404, "not_found", "No quote with that id.");
    if (body.data.price !== undefined && existing.status !== "in-progress" && existing.status !== "awaiting-approval") {
      return apiError(409, "already_decided", `This quote is ${existing.status}, so its price can no longer be changed here.`);
    }
    if (body.data.price !== undefined && !(await setAgentPrice(id, body.data.price))) {
      return apiError(409, "already_decided", "This quote was just decided, so its price can no longer be changed here.");
    }
    if (body.data.notes !== undefined) await setAgentNotes(id, body.data.notes === "" ? null : body.data.notes);
    const quote = await getQuote(id);
    return quote === null ? apiError(404, "not_found", "No quote with that id.") : json({ quote: quoteDetail(quote) });
  });
}
