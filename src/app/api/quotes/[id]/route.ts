import { z } from "zod";

import { apiError, handle, isUuid, json, quoteDetail, updateAgentFields } from "@/server/agent-api";
import { getQuote } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    notes: z.string().trim().max(1000).nullable().optional(),
    /** A suggested price each, in dollars. The owner sets the real price when approving. */
    proposedPerPiece: z.number().min(0.01).max(10_000).nullable().optional(),
    status: z.unknown().optional(),
    price: z.unknown().optional(),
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
 * PATCH /api/quotes/:id: the assistant's notes and suggested price.
 * Status and the price a customer pays are not changed here: a person approves every quote.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(request, async () => {
    const { id } = await params;
    const body = patchSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return apiError(400, "bad_request", body.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; "));
    if (body.data.status !== undefined || body.data.price !== undefined) {
      return apiError(
        403,
        "needs_a_person",
        "Status and the customer's price are set by a person in the back office. Send proposedPerPiece to suggest a price, and notes to explain it.",
      );
    }
    if (body.data.notes === undefined && body.data.proposedPerPiece === undefined) return apiError(400, "bad_request", "Send notes, proposedPerPiece, or both.");
    if (!isUuid(id) || (await getQuote(id)) === null) return apiError(404, "not_found", "No quote with that id.");
    const notes = body.data.notes === "" ? null : body.data.notes;
    await updateAgentFields(id, { ...(notes !== undefined ? { notes } : {}), ...(body.data.proposedPerPiece !== undefined ? { proposedPerPiece: body.data.proposedPerPiece } : {}) });
    const quote = await getQuote(id);
    return quote === null ? apiError(404, "not_found", "No quote with that id.") : json({ quote: quoteDetail(quote) });
  });
}
