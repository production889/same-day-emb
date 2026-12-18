import { sendInvoice } from "@/server/assistant/service";
import { readJson, rest } from "@/server/assistant/http";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/invoices/{id}/send : without approval_code, texts the owner a code and answers 202;
 * with the code, finalizes and emails the invoice through Stripe. Scope invoices:send.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  return rest(request, "send_invoice", async (caller) => {
    const body = (await readJson(request)) as Record<string, unknown>;
    const key = request.headers.get("idempotency-key");
    const input = { ...(typeof body === "object" && body !== null ? body : {}), invoice_id: id, ...(key && !("idempotency_key" in (body ?? {})) ? { idempotency_key: key } : {}) };
    const result = await sendInvoice(caller, input);
    return { body: result, status: result.status === "approval_required" ? 202 : 200, targetId: id };
  });
}
