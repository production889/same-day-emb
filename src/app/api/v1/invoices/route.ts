import { createInvoiceDraft, listInvoices } from "@/server/assistant/service";
import { readJson, rest } from "@/server/assistant/http";

export const dynamic = "force-dynamic";

/** GET /api/v1/invoices?status=&customer_id=&limit= : newest first. Scope invoices:read. */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  return rest(request, "list_invoices", async (caller) => ({
    body: await listInvoices(caller, {
      ...(params.get("status") ? { status: params.get("status") } : {}),
      ...(params.get("customer_id") ? { customer_id: params.get("customer_id") } : {}),
      ...(params.has("limit") ? { limit: Number(params.get("limit")) } : {}),
    }),
  }));
}

/**
 * POST /api/v1/invoices : create a draft invoice. Never sends. Needs an idempotency key, in the
 * Idempotency-Key header or the body. Scope invoices:write.
 */
export async function POST(request: Request): Promise<Response> {
  return rest(request, "create_invoice_draft", async (caller) => {
    const body = (await readJson(request)) as Record<string, unknown>;
    const key = request.headers.get("idempotency-key");
    const result = await createInvoiceDraft(caller, key && typeof body === "object" && body !== null && !("idempotency_key" in body) ? { ...body, idempotency_key: key } : body);
    return { body: result, status: result.replayed ? 200 : 201, targetId: result.invoice.id };
  });
}
