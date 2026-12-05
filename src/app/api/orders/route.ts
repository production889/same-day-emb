import { handle, json, orderSummary } from "@/server/agent-api";
import { listInvoices } from "@/server/invoice-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/orders: the back office's invoices, most recently changed first (up to 200). */
export async function GET(request: Request) {
  return handle(request, async () => json({ orders: (await listInvoices()).map(orderSummary) }));
}
