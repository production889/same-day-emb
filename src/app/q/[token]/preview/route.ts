import { NextResponse, type NextRequest } from "next/server";

import { getLatestMockup, getQuoteByToken } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The preview image for a customer's quote page. Needs the quote's link token. */
export async function GET(_request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const quote = /^[0-9a-f]{64}$/.test(token) ? await getQuoteByToken(token) : null;
  const image = quote ? await getLatestMockup(quote.id) : null;
  if (image === null) return new NextResponse("Not found", { status: 404 });

  return new NextResponse(new Uint8Array(image.bytes), {
    headers: { "Content-Type": image.contentType, "Cache-Control": "private, max-age=300" },
  });
}
