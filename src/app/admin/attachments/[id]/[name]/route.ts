import { NextResponse } from "next/server";
import { z } from "zod";

import { attachmentStream, getAttachment } from "@/server/attachments";
import { isAdmin } from "@/server/auth";

export const runtime = "nodejs";

/** Sends an attached file to signed-in staff. Only PNG and JPG photos open in the page; everything else downloads. */
export async function GET(request: Request, context: { params: Promise<{ id: string; name: string }> }): Promise<Response> {
  if (!(await isAdmin())) return new NextResponse("Sign in first", { status: 401 });
  const id = z.uuid().safeParse((await context.params).id);
  const file = id.success ? await getAttachment(id.data) : null;
  if (file === null) return new NextResponse("Not found", { status: 404 });
  const inline = file.kind === "image" && new URL(request.url).searchParams.get("download") === null;
  return new NextResponse(attachmentStream(file), {
    headers: {
      "Content-Type": file.content_type,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${file.file_name}"`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
