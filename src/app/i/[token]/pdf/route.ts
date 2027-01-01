import { type NextRequest } from "next/server";

import { getInvoiceByToken } from "@/server/invoice-db";
import { invoicePdfResponse } from "@/server/invoice-pdf";
import { syncInvoice } from "@/server/invoicing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The customer's PDF of their finished invoice. Needs the invoice's link token. */
export async function GET(_request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const found = /^[0-9a-f]{64}$/.test(token) ? await getInvoiceByToken(token) : null;
  if (found === null) return new Response("Not found", { status: 404 });
  // Ask Stripe first, so a payment made a minute ago shows as paid.
  return invoicePdfResponse(await syncInvoice(found));
}
