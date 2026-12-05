import { randomUUID } from "node:crypto";

import { z } from "zod";

import { apiError, createAgentQuote, handle, json, listQuoteIds, priceSchema, quoteDetail, quoteSummary } from "@/server/agent-api";
import { QUOTE_STATUSES, claimOwnerNotification, getQuote, releaseOwnerNotification } from "@/server/db";
import { isOwnerEmailConfigured, sendOwnerQuoteEmail } from "@/server/notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const text = (max: number) => z.string().trim().min(1).max(max);

const createSchema = z
  .object({
    /** Optional id chosen by the caller, so a retried request cannot create the quote twice. */
    id: z.uuid().optional(),
    customerName: text(80),
    customerEmail: z.email().max(120),
    customerPhone: text(30).optional(),
    items: z
      .array(z.object({ description: text(120), quantity: z.number().int().min(1).max(100_000), color: text(40).optional() }).strict())
      .min(1)
      .max(1, "A quote holds one item. Create one quote per item."),
    neededBy: text(60).optional(),
    decorationMethod: text(60).optional(),
    placement: text(120).optional(),
    notes: text(1000).optional(),
    /** The assistant's price. It waits for the owner's approval. */
    price: priceSchema.optional(),
  })
  .strict();

/** GET /api/quotes: quotes, newest first. Optional ?status= and ?limit= (default 50, most 200). */
export async function GET(request: Request) {
  return handle(request, async () => {
    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status");
    const status = QUOTE_STATUSES.find((option) => option === statusParam) ?? null;
    if (statusParam !== null && status === null) return apiError(400, "bad_status", `status must be one of: ${QUOTE_STATUSES.join(", ")}`);
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 200);
    const ids = await listQuoteIds(status, limit);
    const quotes = (await Promise.all(ids.map((id) => getQuote(id)))).filter((quote) => quote !== null);
    return json({ quotes: quotes.map(quoteSummary) });
  });
}

/** POST /api/quotes: creates a request that waits for the owner's approval, with the assistant's price if it sent one. */
export async function POST(request: Request) {
  return handle(request, async () => {
    const body = createSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return apiError(400, "bad_request", body.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; "));
    const item = body.data.items[0];
    if (!item) return apiError(400, "bad_request", "items: at least one item is needed");
    const id = body.data.id ?? randomUUID();
    const created = await createAgentQuote({
      id,
      customerName: body.data.customerName,
      customerEmail: body.data.customerEmail.toLowerCase(),
      customerPhone: body.data.customerPhone ?? null,
      item: { description: item.description, color: item.color ?? null, quantity: item.quantity },
      neededBy: body.data.neededBy ?? null,
      decorationMethod: body.data.decorationMethod ?? null,
      placement: body.data.placement ?? null,
      notes: body.data.notes ?? null,
      price: body.data.price ?? null,
    });
    if (!created) return apiError(409, "already_exists", "A quote with that id already exists.");
    const quote = await getQuote(id);
    if (quote === null) return apiError(500, "server_error", "The quote was not saved.");

    // Tell the owner a request is waiting, the same way the website chat does. Best effort.
    if (isOwnerEmailConfigured() && (await claimOwnerNotification(id))) {
      const sent = await sendOwnerQuoteEmail(quote).catch(() => false);
      if (!sent) await releaseOwnerNotification(id).catch(() => undefined);
    }
    return json({ quote: quoteDetail(quote) }, 201);
  });
}
