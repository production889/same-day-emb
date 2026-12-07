import { NextResponse } from "next/server";
import { z } from "zod";

import { isAdmin } from "@/server/auth";
import { getTextPicture } from "@/server/sms-db";

export const runtime = "nodejs";

/** A picture a customer texted in, for signed-in staff. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await isAdmin())) return new NextResponse("Sign in first", { status: 401 });
  const id = z.uuid().safeParse((await context.params).id);
  const picture = id.success ? await getTextPicture(id.data) : null;
  if (picture === null) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(picture.bytes), {
    headers: {
      "Content-Type": picture.contentType,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=86400",
    },
  });
}
