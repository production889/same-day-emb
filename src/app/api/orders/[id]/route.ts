import { apiError, handle, isUuid, json, orderDetail } from "@/server/agent-api";
import { getInvoice } from "@/server/invoice-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/orders/:id: everything about one order. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(request, async () => {
    const { id } = await params;
    const invoice = isUuid(id) ? await getInvoice(id) : null;
    return invoice === null ? apiError(404, "not_found", "No order with that id.") : json({ order: orderDetail(invoice) });
  });
}
