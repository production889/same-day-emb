import { NextResponse } from "next/server";
import { z } from "zod";

import { MAX_FILES_PER_UPLOAD, MAX_PLAIN_POST_BYTES, checkOrderFile } from "@/domain/artwork-files";
import { currentUser } from "@/server/auth";
import { addArtwork, submitVersion, type NewFile } from "@/server/digitizing-db";

export const runtime = "nodejs";

/**
 * Files for a digitizing order: artwork from the office, or a finished design. A plain form post that
 * answers with a redirect back to the order. Who may do which is decided in digitizing-db.ts.
 *
 * The page sends files in parts through ../uploads instead. This is what it falls back to without
 * JavaScript, for small files: Vercel refuses a request over about 4.5 MB before it gets here.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const user = await currentUser();
  if (user === null) return new NextResponse("Sign in first", { status: 401 });
  // Only this site's own pages may post here.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return new NextResponse("Forbidden", { status: 403 });
  const id = z.uuid().safeParse((await context.params).id);
  if (!id.success) return new NextResponse("Not found", { status: 404 });

  const form = await request.formData().catch(() => null);
  if (form === null) return new NextResponse("Bad upload", { status: 400 });
  const back = (query: string) => NextResponse.redirect(new URL(`/admin/digitizing/${id.data}?${query}`, request.url), 303);

  const uploads = form.getAll("files").filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);
  if (uploads.length === 0) return back("error=none");
  if (uploads.length > MAX_FILES_PER_UPLOAD) return back("error=too-many");
  if (uploads.reduce((total, upload) => total + upload.size, 0) > MAX_PLAIN_POST_BYTES) return back("error=plain-too-big");
  const design = form.get("purpose") === "design";
  const files: NewFile[] = [];
  for (const upload of uploads) {
    const bytes = new Uint8Array(await upload.arrayBuffer());
    const checked = checkOrderFile(upload.name, bytes, bytes.byteLength, design ? "design" : "artwork");
    if (typeof checked === "string") return back(`error=${checked === "empty" ? "none" : checked === "size" ? "too-big" : checked}`);
    files.push({ ...checked, bytes });
  }

  const note = (form.get("note") ?? "").toString().replace(/\r\n/g, "\n").trim().slice(0, 2000) || null;
  const result = design ? await submitVersion(id.data, files, note) : await addArtwork(id.data, files);
  if (result === "ok") return back(`notice=${design ? "submitted" : "artwork"}`);
  if (result === "ok-not-emailed") return back("notice=submitted&email=failed");
  return back(`error=${result}`);
}
