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
const MAX_LOGO_BYTES = 3 * 1024 * 1024;
const MAX_BODY_CHARS = 4 * 1024 * 1024 + 4096;

const PNG_DATA_URL_PREFIX = "data:image/png;base64,";
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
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
  spec: z.object({
    category: z.enum(["tshirts", "performance-tees", "polos", "hats", "hoodies"]),
    color: plainWords,
    placement: plainWords.nullable(),
    method: z.enum(DECORATION_METHODS).nullable(),
  }),
});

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
  const { conversationId, logo, spec } = parsed.data;

  const logoBase64 = logo.slice(PNG_DATA_URL_PREFIX.length);
  if (!/^[A-Za-z0-9+/]+=*$/.test(logoBase64)) return fail("We couldn't read that logo. Please try another file.", 400);
  const logoBytes = Buffer.from(logoBase64, "base64");
  // The file type is checked from the bytes themselves, not from what the browser claims.
  if (logoBytes.length > MAX_LOGO_BYTES || !logoBytes.subarray(0, 8).equals(PNG_MAGIC)) {
    return fail("We couldn't read that logo. Please try another file.", 400);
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
    const mockupBase64 = await generateMockup(logoBase64, spec);
    await saveMockupFiles(conversationId, logoBytes, Buffer.from(mockupBase64, "base64"));
    return NextResponse.json({ image: `data:image/jpeg;base64,${mockupBase64}` });
  } catch (error) {
    console.error("mockup failed:", error instanceof Error ? error.message : "unknown error");
    return fail("We couldn't create a preview just now. Our team will send a proof with your quote.", 502);
  }
}
