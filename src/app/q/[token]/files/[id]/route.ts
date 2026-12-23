import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { attachmentStream, getAttachment } from "@/server/attachments";
import { getQuoteByToken } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** An image staff attached to this quote and chose to show the customer. Needs the quote's link token. */
export async function GET(_request: NextRequest, context: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await context.params;
  const quote = /^[0-9a-f]{64}$/.test(token) ? await getQuoteByToken(token) : null;
  const fileId = z.uuid().safeParse(id);
  const file = quote && fileId.success ? await getAttachment(fileId.data) : null;
  if (!quote || !file || file.owner_type !== "quote" || file.owner_id !== quote.id || !file.customer_can_see || file.kind !== "image") {
    return new NextResponse("Not found", { status: 404 });
  }
  return new NextResponse(attachmentStream(file), {
    headers: { "Content-Type": file.content_type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300" },
  });
}
