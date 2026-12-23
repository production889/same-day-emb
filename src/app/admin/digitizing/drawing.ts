import { NextResponse } from "next/server";

import { designSvg, readDst } from "@/domain/dst";

/** The picture drawn from a DST's stitches, or "not found" when there is no file or it can't be read. */
export function drawing(file: { bytes: Uint8Array } | null): Response {
  const design = file === null ? null : readDst(file.bytes);
  if (design === null) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(designSvg(design), {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
