import { apiError, handle, isUuid, json } from "@/server/agent-api";
import { getQuote } from "@/server/db";
import { customerPayUrl } from "@/server/site-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/quotes/:id/payment-link: the payment link for a quote a person has approved.
 *
 * The link charges the approved total. It opens Stripe only after the owner has released it in the back
 * office ("Send payment link to customer"); `active` says whether that has happened. This route does not
 * approve anything and does not release the link.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(request, async () => {
    const { id } = await params;
    const quote = isUuid(id) ? await getQuote(id) : null;
    if (quote === null) return apiError(404, "not_found", "No quote with that id.");
    if (quote.status === "paid") return apiError(409, "already_paid", "This quote is already paid.");
    if (quote.status !== "approved" || quote.public_token === null || quote.final_total === null) {
      return apiError(409, "not_approved", "This quote has no payment link yet. A person must approve it in the back office first.");
    }
    return json({ url: customerPayUrl(quote.public_token), total: quote.final_total, active: quote.payment_link_sent_at !== null });
  });
}
