import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { audit } from "@/server/assistant/audit";
import { ApiError } from "@/server/assistant/errors";
import { authenticate, json } from "@/server/assistant/http";
import type { Caller } from "@/server/assistant/oauth";
import {
  createCustomer,
  createCustomerInput,
  createInvoiceDraft,
  createInvoiceDraftInput,
  getInvoiceById,
  getInvoiceInput,
  listInvoices,
  listInvoicesInput,
  searchCustomers,
  searchCustomersInput,
  sendInvoice,
  sendInvoiceInput,
  updateInvoiceDraft,
  updateInvoiceDraftInput,
} from "@/server/assistant/service";
import { clientKey } from "@/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The remote MCP server for the owner's AI assistants (ChatGPT, Claude), on the official TypeScript SDK
 * with the Streamable HTTP transport, stateless: each POST is answered on its own with JSON, which suits
 * a serverless host. Every request needs an OAuth access token (see /.well-known/oauth-protected-resource).
 * The tools call the same code as the REST API in /api/v1 (src/server/assistant/service.ts).
 */

const INSTRUCTIONS = [
  "Same Day OS is the back office of Same Day Embroidery, a custom embroidery and print shop. These tools act for the shop's owner.",
  "Invoices are always created as drafts. Totals and California sales tax are worked out by the server: never calculate or send totals yourself.",
  "Prices: use only prices the owner gives you. Never invent a price.",
  "Sending is two steps. send_invoice without approval_code texts the owner a 6-digit code and sends nothing. Ask the owner for the code, then call send_invoice again with approval_code and the same idempotency_key. Never guess a code.",
  "Use a new idempotency_key (a UUID) for each new invoice or send, and the same key when retrying the same request.",
].join("\n");

function result(body: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(body, null, 2) }], structuredContent: body as Record<string, unknown> };
}

function failure(error: unknown): CallToolResult {
  const body =
    error instanceof ApiError
      ? { error: { code: error.code, message: error.message, details: error.details } }
      : { error: { code: "server_error", message: "Something went wrong on our side. Nothing was sent. Try again in a minute." } };
  if (!(error instanceof ApiError)) console.error("MCP tool error:", error instanceof Error ? error.message : "unknown error");
  return { content: [{ type: "text", text: JSON.stringify(body, null, 2) }], isError: true };
}

function buildServer(caller: Caller, ip: string): McpServer {
  const server = new McpServer({ name: "same-day-os", title: "Same Day OS", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const tool = <Shape extends Record<string, unknown>>(
    name: string,
    config: { title: string; description: string; inputSchema: Shape; annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean } },
    run: (input: unknown) => Promise<unknown>,
    target: (input: Record<string, unknown>, output: unknown) => string | null,
  ) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the SDK's generic shape type is checked by zod at runtime
    server.registerTool(name, config as any, async (input: Record<string, unknown>) => {
      try {
        const output = await run(input);
        await audit({ caller, surface: "mcp", action: name, targetId: target(input, output), outcome: "ok", ip });
        return result(output);
      } catch (error) {
        await audit({ caller, surface: "mcp", action: name, targetId: typeof input?.invoice_id === "string" ? input.invoice_id : null, outcome: error instanceof ApiError ? error.code : "server_error", ip });
        return failure(error);
      }
    });
  };
  const invoiceId = (_input: Record<string, unknown>, output: unknown) => (output as { invoice?: { id?: string } })?.invoice?.id ?? null;

  tool(
    "search_customers",
    {
      title: "Search customers",
      description: "Find customers by part of a name, company, email or phone number.",
      inputSchema: searchCustomersInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) => searchCustomers(caller, input),
    () => null,
  );
  tool(
    "create_customer",
    {
      title: "Add a customer",
      description: "Adds a customer. If one already has the email, that customer is returned instead (created: false).",
      inputSchema: createCustomerInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (input) => createCustomer(caller, input),
    (_input, output) => (output as { customer?: { id?: string } })?.customer?.id ?? null,
  );
  tool(
    "create_invoice_draft",
    {
      title: "Create a draft invoice",
      description:
        "Creates a DRAFT invoice in Same Day OS. Never sends it or charges anyone. Give each line's price in cents as the owner set it; the server works out totals and sales tax. Returns the invoice with its admin_url and what's still needed before it can be sent.",
      inputSchema: createInvoiceDraftInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (input) => createInvoiceDraft(caller, input),
    invoiceId,
  );
  tool(
    "get_invoice",
    {
      title: "Get an invoice",
      description: "Reads one invoice: customer, lines, server-calculated totals, status, problems blocking sending, and admin_url.",
      inputSchema: getInvoiceInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) => getInvoiceById(caller, input),
    invoiceId,
  );
  tool(
    "list_invoices",
    {
      title: "List invoices",
      description: "Lists invoices, newest first. Filter by status (draft, open, paid, void) or customer.",
      inputSchema: listInvoicesInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) => listInvoices(caller, input),
    () => null,
  );
  tool(
    "update_invoice_draft",
    {
      title: "Update a draft invoice",
      description: "Changes a draft. Fields left out stay as they are; items, if given, replace every line. Only drafts can change. Totals and tax are recalculated by the server.",
      inputSchema: updateInvoiceDraftInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (input) => updateInvoiceDraft(caller, input),
    invoiceId,
  );
  tool(
    "send_invoice",
    {
      title: "Send an invoice (needs the owner's code)",
      description:
        "Step 1, without approval_code: texts the owner a 6-digit code and sends NOTHING (status approval_required). Step 2, after the owner tells you the code: call again with approval_code and the same idempotency_key to finalize the invoice and have Stripe email it to the customer. Never guess a code. Never charges a card.",
      inputSchema: sendInvoiceInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    (input) => sendInvoice(caller, input),
    invoiceId,
  );
  return server;
}

export async function POST(request: Request): Promise<Response> {
  // Browsers on other sites may not call this endpoint (DNS rebinding and cross-site use).
  const origin = request.headers.get("origin");
  const sameSite = (() => {
    try {
      return origin === null || new URL(origin).host === new URL(request.url).host;
    } catch {
      return false;
    }
  })();
  if (!sameSite) {
    return json({ error: { code: "forbidden_origin", message: "Requests from other websites are not accepted." } }, 403);
  }
  const caller = await authenticate(request, "/api/mcp");
  if (caller instanceof Response) return caller;
  const server = buildServer(caller, clientKey(request.headers));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    void server.close();
  }
}

/** Stateless server: no event stream to open and no session to end. */
const notAllowed = () => json({ error: { code: "method_not_allowed", message: "Use POST." } }, 405);
export const GET = notAllowed;
export const DELETE = notAllowed;
