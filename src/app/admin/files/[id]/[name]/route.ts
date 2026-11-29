import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { isAdmin } from "@/server/auth";
import { getQuoteFile } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Serves a quote's logo or preview image to the signed-in owner only. */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string; name: string }> }) {
  // Answer "not found" to anyone not signed in, so the route gives nothing away.
  if (!(await isAdmin())) return new NextResponse("Not found", { status: 404 });

  const { id, name } = await context.params;
  const quoteId = z.uuid().safeParse(id);
  const file = quoteId.success ? await getQuoteFile(quoteId.data, name) : null;
  if (file === null) return new NextResponse("Not found", { status: 404 });

  return new NextResponse(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.contentType,
      "Cache-Control": "private, no-store",
    },
  });
}
