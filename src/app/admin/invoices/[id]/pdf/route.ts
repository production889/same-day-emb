import { type NextRequest } from "next/server";
import { z } from "zod";

import { isAdmin } from "@/server/auth";
import { getInvoice } from "@/server/invoice-db";
import { invoicePdfResponse } from "@/server/invoice-pdf";
import { syncInvoice } from "@/server/invoicing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The PDF of a finished invoice, for staff to download, print or attach. Drafts have none. */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return new Response("Sign in first", { status: 401 });
  const id = z.uuid().safeParse((await context.params).id);
  const found = id.success ? await getInvoice(id.data) : null;
  if (found === null || found.status === "draft") return new Response("Not found", { status: 404 });
  return invoicePdfResponse(await syncInvoice(found));
}
