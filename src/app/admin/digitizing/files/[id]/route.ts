import { NextResponse } from "next/server";
import { z } from "zod";

import { showsInPage } from "@/domain/artwork-files";
import { currentUser } from "@/server/auth";
import { getOrderFile } from "@/server/digitizing-db";
import { streamBytes } from "@/server/stream-bytes";

export const runtime = "nodejs";

/** A file on a digitizing order, for the office and the digitizer it was sent to. Only PNG and JPEG open in the page. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const user = await currentUser();
  if (user === null) return new NextResponse("Sign in first", { status: 401 });
  const id = z.uuid().safeParse((await context.params).id);
  const file = id.success ? await getOrderFile(id.data) : null;
  if (file === null) return new NextResponse("Not found", { status: 404 });
  // PNG and JPEG open in the page; anything else, an iPhone photo included, is downloaded as it was sent.
  const inline = showsInPage(file.contentType) && new URL(request.url).searchParams.get("download") === null;
  return new NextResponse(streamBytes(file.bytes), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${file.fileName}"`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      // Not stored: a digitizer loses access when the order moves to someone else.
      "Cache-Control": "private, no-store",
    },
  });
}
