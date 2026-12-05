import { getUpload, isUuid } from "@/server/agent-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/uploads/:id/:name: serves an uploaded image. No key is needed, because customers see these
 * images on their quote page; the id in the address cannot be guessed. Images are never deleted.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  const { id, name } = await params;
  const upload = isUuid(id) ? await getUpload(id) : null;
  if (upload === null || upload.fileName !== name) return Response.json({ error: { code: "not_found", message: "No image at that address." } }, { status: 404 });
  return new Response(new Uint8Array(upload.bytes), {
    headers: {
      "Content-Type": upload.contentType,
      "Content-Disposition": `inline; filename="${upload.fileName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
