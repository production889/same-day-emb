import { NextResponse } from "next/server";
import { z } from "zod";

import { LIBRARY_OWNER_ID, MAX_FILES_PER_UPLOAD, checkFile } from "@/domain/files";
import { OWNER_TYPES, ownerExists, saveAttachment } from "@/server/attachments";
import { isAdmin } from "@/server/auth";

import { ownerPage } from "./where";

export const runtime = "nodejs";

/**
 * Staff upload files to an invoice, a quote or a customer. A plain form post, so it works without
 * JavaScript; it answers with a redirect back to the page, saying how it went. Vercel refuses it over
 * 4.5 MB in all, so with JavaScript the page sends files in parts instead (uploads/route.ts).
 */
export async function POST(request: Request): Promise<Response> {
  if (!(await isAdmin())) return new NextResponse("Sign in first", { status: 401 });
  // Only this site's own pages may post here.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return new NextResponse("Forbidden", { status: 403 });

  const form = await request.formData().catch(() => null);
  if (form === null) return new NextResponse("Bad upload", { status: 400 });
  const ownerId = z.uuid().safeParse(form.get("ownerId"));
  // The design library's "No customer" choice keeps the file in the library alone.
  const ownerType = ownerId.success && ownerId.data === LIBRARY_OWNER_ID ? "library" : OWNER_TYPES.find((type) => type === form.get("ownerType"));
  if (!ownerType || !ownerId.success || !(await ownerExists(ownerType, ownerId.data))) return new NextResponse("Not found", { status: 404 });
  const back = (result: string) => NextResponse.redirect(new URL(`${ownerPage(ownerType, ownerId.data)}?files=${result}#files`, request.url), 303);

  const files = form.getAll("files").filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);
  if (files.length === 0) return back("none");
  if (files.length > MAX_FILES_PER_UPLOAD) return back("too-many");
  const checked = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = checkFile(file.name, bytes);
    if (typeof result === "string") return back(result === "empty" ? "none" : result);
    checked.push({ ...result, bytes });
  }
  const customerCanSee = form.get("customerCanSee") === "yes";
  for (const file of checked) await saveAttachment({ ownerType, ownerId: ownerId.data, customerCanSee, ...file });
  return back(`added-${checked.length}`);
}
