import { randomUUID } from "node:crypto";

import { MAX_UPLOAD_BYTES, apiError, handle, imageType, json, safeFileName, saveUpload, uploadPath } from "@/server/agent-api";
import { isOverRateLimit } from "@/server/db";
import { siteUrl } from "@/server/site-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAILY_UPLOADS = 300;
const TOO_LARGE = `The image is too large. The most is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`;

/**
 * POST /api/uploads: stores one image (multipart form field "file") and returns its permanent address.
 * Only the assistant's key may upload. PNG, JPEG and WebP only, checked by the file's contents.
 * Uploads are kept in the site's database and are never deleted, so the address does not expire.
 */
export async function POST(request: Request) {
  return handle(request, async () => {
    if (Number(request.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024) return apiError(413, "too_large", TOO_LARGE);
    if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
      return apiError(400, "bad_request", 'Send the image as multipart form data, in a field named "file".');
    }
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return apiError(400, "bad_request", 'Send the image as multipart form data, in a field named "file".');
    if (file.size > MAX_UPLOAD_BYTES) return apiError(413, "too_large", TOO_LARGE);
    const bytes = Buffer.from(await file.arrayBuffer());
    const type = imageType(bytes);
    if (type === null) return apiError(400, "not_an_image", "Only PNG, JPG and WebP images can be uploaded.");
    if (await isOverRateLimit("agent-upload", "all", DAILY_UPLOADS, 86_400)) return apiError(429, "rate_limited", "Too many uploads today. Try again tomorrow.");

    const id = randomUUID();
    const fileName = safeFileName(file.name, type);
    await saveUpload(id, fileName, type, bytes);
    return json({ url: `${siteUrl()}${uploadPath(id, fileName)}`, fileName, contentType: type, bytes: bytes.length }, 201);
  });
}
