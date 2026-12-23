import { NextResponse } from "next/server";
import { z } from "zod";

import { isShopRole } from "@/domain/staff";
import { currentUser } from "@/server/auth";
import { getJobDst } from "@/server/production-db";
import { streamBytes } from "@/server/stream-bytes";

export const runtime = "nodejs";

/** The floor's Open DST button: the newest DST on the job's quote, as a download. Anyone who works in the shop. */
export async function GET(_request: Request, context: { params: Promise<{ jobId: string }> }): Promise<Response> {
  const user = await currentUser();
  if (user === null) return new NextResponse("Sign in first", { status: 401 });
  if (!isShopRole(user.role)) return new NextResponse("Not found", { status: 404 });
  const id = z.uuid().safeParse((await context.params).jobId);
  const file = id.success ? await getJobDst(id.data) : null;
  if (file === null) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(streamBytes(file.bytes), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
