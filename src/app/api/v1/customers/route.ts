import { createCustomer, searchCustomers } from "@/server/assistant/service";
import { readJson, rest } from "@/server/assistant/http";

export const dynamic = "force-dynamic";

/** GET /api/v1/customers?q=&limit= : search customers. Scope customers:read. */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  return rest(request, "search_customers", async (caller) => ({
    body: await searchCustomers(caller, { query: params.get("q") ?? "", ...(params.has("limit") ? { limit: Number(params.get("limit")) } : {}) }),
  }));
}

/** POST /api/v1/customers : add a customer (or return the one with that email). Scope customers:write. */
export async function POST(request: Request): Promise<Response> {
  return rest(request, "create_customer", async (caller) => {
    const result = await createCustomer(caller, await readJson(request));
    return { body: result, status: result.created ? 201 : 200, targetId: result.customer.id };
  });
}
