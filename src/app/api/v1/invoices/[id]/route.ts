import { getInvoiceById, updateInvoiceDraft } from "@/server/assistant/service";
import { readJson, rest } from "@/server/assistant/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** GET /api/v1/invoices/{id}. Scope invoices:read. */
export async function GET(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  return rest(request, "get_invoice", async (caller) => ({ body: await getInvoiceById(caller, { invoice_id: id }), targetId: id }));
}

/** PATCH /api/v1/invoices/{id} : change a draft. Fields left out stay as they are. Scope invoices:write. */
export async function PATCH(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  return rest(request, "update_invoice_draft", async (caller) => {
    const body = await readJson(request);
    return { body: await updateInvoiceDraft(caller, { ...(typeof body === "object" && body !== null ? body : {}), invoice_id: id }), targetId: id };
  });
}
