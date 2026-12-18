import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { DECORATION_METHODS } from "@/domain/project";
import { generateMockup } from "@/server/ai/mockup";
import { countMockups, quoteExists, saveMockupFiles } from "@/server/db";
import { LIMITS, isLimited } from "@/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** Image generation costs far more than a chat message, so the limits are tight. */
const MAX_MOCKUPS_PER_CHAT = 3;
// Hosted functions cap the request body at about 4.5 MB, so stay under it.
const MAX_LOGO_BYTES = 2.25 * 1024 * 1024;
const MAX_ITEM_PHOTO_BYTES = 700 * 1024;
const MAX_BODY_CHARS = 4 * 1024 * 1024 + 4096;

const PNG_DATA_URL_PREFIX = "data:image/png;base64,";
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_DATA_URL_PREFIX = "data:image/jpeg;base64,";
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
// Customer-supplied words that end up in the image prompt: plain words only.
const plainWords = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9 ,/&'-]+$/);

const bodySchema = z.object({
  conversationId: z.uuid(),
  logo: z.string().startsWith(PNG_DATA_URL_PREFIX).max(MAX_BODY_CHARS),
  /** Photo of the customer's own item. Required for a customer-item preview. */
  itemPhoto: z.string().startsWith(JPEG_DATA_URL_PREFIX).max(MAX_BODY_CHARS).optional(),
  spec: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("our-garment"),
      category: z.enum(["tshirts", "performance-tees", "polos", "hats", "hoodies"]),
      color: plainWords,
      placement: plainWords.nullable(),
      method: z.enum(DECORATION_METHODS).nullable(),
    }),
    z.object({
      kind: z.literal("customer-item"),
      placement: plainWords,
      method: z.enum(DECORATION_METHODS).nullable(),
    }),
  ]),
});

/** Decodes an image sent as a data URL and checks its type from the bytes themselves, not from what the browser claims. */
function decodeImage(dataUrl: string, prefix: string, magic: Buffer, maxBytes: number): { bytes: Buffer } | null {
  const base64 = dataUrl.slice(prefix.length);
  if (!/^[A-Za-z0-9+/]+=*$/.test(base64)) return null;
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > maxBytes || !bytes.subarray(0, magic.length).equals(magic)) return null;
  return { bytes };
}

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: NextRequest) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_CHARS + 4096) {
    return fail("That image is too large. Please use a smaller logo file.", 413);
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return fail("Invalid request.", 400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return fail("We couldn't read that logo. Please try a PNG or JPG file.", 400);
  const { conversationId, logo, itemPhoto, spec } = parsed.data;

  const logoImage = decodeImage(logo, PNG_DATA_URL_PREFIX, PNG_MAGIC, MAX_LOGO_BYTES);
  if (logoImage === null) return fail("We couldn't read that logo. Please try another file.", 400);

  let itemImage: { bytes: Buffer } | null = null;
  if (spec.kind === "customer-item") {
    itemImage = itemPhoto ? decodeImage(itemPhoto, JPEG_DATA_URL_PREFIX, JPEG_MAGIC, MAX_ITEM_PHOTO_BYTES) : null;
    if (itemImage === null) return fail("We couldn't read the photo of your item. Please try another photo.", 400);
  }

  try {
    // A preview needs a chat that the site has already saved, so this route cannot be called on its own.
    if (!(await quoteExists(conversationId))) return fail("Please start a chat before requesting a preview.", 404);
    if (await isLimited(LIMITS.mockup, request.headers)) {
      return fail("We've made a lot of previews recently. Our team will send a proof with your quote.", 429);
    }
    if ((await countMockups(conversationId)) >= MAX_MOCKUPS_PER_CHAT) {
      return fail("That's the limit for previews in one chat. Our team will send a final proof with your quote.", 429);
    }
    const mockupBase64 = await generateMockup(
      { contentType: "image/png", bytes: logoImage.bytes },
      spec,
      itemImage ? { contentType: "image/jpeg", bytes: itemImage.bytes } : undefined,
      conversationId,
    );
    await saveMockupFiles(conversationId, logoImage.bytes, Buffer.from(mockupBase64, "base64"), itemImage?.bytes ?? null);
    return NextResponse.json({ image: `data:image/jpeg;base64,${mockupBase64}` });
  } catch (error) {
    console.error("mockup failed:", error instanceof Error ? error.message : "unknown error");
    return fail("We couldn't create a preview just now. Our team will send a proof with your quote.", 502);
  }
}
