import "server-only";

import type { ProductCategory } from "@/config/pricing";
import { readImageUsage } from "@/domain/api-cost";
import type { DecorationMethod } from "@/domain/project";
import { recordImageUsage } from "@/server/usage";

import { describeOpenAiError } from "./intake-agent";

/**
 * AI preview mockups: sends the customer's logo to OpenAI's image model and
 * asks for a product photo with the logo applied. The result is a sales
 * preview only. Image models can redraw a logo slightly, so the customer is
 * told it is approximate and the team confirms the final proof.
 */

/** A preview on a garment we would supply, drawn from a description. */
export interface OurGarmentSpec {
  kind: "our-garment";
  category: Exclude<ProductCategory, "other">;
  color: string;
  placement: string | null;
  method: DecorationMethod | null;
}

/** A preview on the customer's own item, drawn onto the photo they sent. */
export interface CustomerItemSpec {
  kind: "customer-item";
  placement: string;
  method: DecorationMethod | null;
}

export type MockupSpec = OurGarmentSpec | CustomerItemSpec;

const OPENAI_IMAGES_URL = `${process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1"}/images/edits`;
const REQUEST_TIMEOUT_MS = 150_000;

const GARMENT_LABELS: Record<OurGarmentSpec["category"], string> = {
  tshirts: "crew neck cotton t-shirt",
  "performance-tees": "athletic performance t-shirt",
  polos: "short sleeve polo shirt",
  hats: "structured six-panel baseball cap",
  hoodies: "pullover hoodie",
};

const KEEP_LOGO_EXACT =
  "Reproduce the logo exactly as provided: the same shapes, letters, spelling, proportions and colors. Do not add, remove, redraw or restyle any part of it. If the logo was photographed on fabric, paper or a screen, use only the logo itself, not its background, wrinkles or shadows.";

function decorationPhrase(method: DecorationMethod): string {
  return method === "embroidery" ? "as embroidery, stitched with visible thread texture" : "as a flat, full-color printed transfer";
}

/** `photos` is how many photos of the garment come before the logo: none, its front, or its front and back. */
export function buildMockupPrompt(spec: MockupSpec, photos = 0): string {
  if (spec.kind === "customer-item") {
    return [
      "The first image is a photo of the customer's own item. The second image is their logo.",
      `Show the same item from the first image with the logo applied ${decorationPhrase(spec.method ?? "embroidery")}, on the ${spec.placement}, at a realistic size for that placement.`,
      "Keep the item exactly as photographed: the same product, color, material, shape and details. Present it as a clean product photo on a plain light gray studio background with soft, even lighting.",
      KEEP_LOGO_EXACT,
      "No other text, logos, watermarks, people or props.",
    ].join(" ");
  }

  const garment = GARMENT_LABELS[spec.category];
  const placement = spec.placement ?? (spec.category === "hats" ? "front panel" : "left chest");
  const method = spec.method ?? (spec.category === "hats" || spec.category === "polos" ? "embroidery" : "dtf");
  const decoration = decorationPhrase(method);
  const onBack = /\bback\b/i.test(placement);
  const frontToo = /front|chest|side|sleeve/i.test(placement);
  const view = !onBack ? "front view" : frontToo ? "shown twice side by side, front view and back view" : "back view";

  if (photos > 0) {
    return [
      photos > 1 ? "The first image is the front of a blank garment, the second image is its back, and the last image is the customer's logo." : "The first image is a blank garment. The last image is the customer's logo.",
      `Create a photorealistic product mockup photo of that same garment in ${spec.color}, ${view}, centered on a plain light gray studio background with soft, even lighting.`,
      "Keep its exact product shape, color, material, seams and details.",
      `Apply the logo ${decoration}, on the ${placement}, at a realistic size for that placement.`,
      KEEP_LOGO_EXACT,
      "No other text, logos, brand labels, watermarks, people or props.",
    ].join(" ");
  }

  return [
    `Create a photorealistic product mockup photo of one ${spec.color} ${garment}, ${view}, centered on a plain light gray studio background with soft, even lighting.`,
    `Apply the logo from the provided image ${decoration}, on the ${placement}, at a realistic size for that placement.`,
    KEEP_LOGO_EXACT,
    "No other text, logos, brand labels, watermarks, people or props.",
  ].join(" ");
}

/** A picture to draw from: PNG, JPEG or WebP. */
export interface SourceImage {
  contentType: string;
  bytes: Buffer;
}

const dataUrl = (image: SourceImage) => `data:${image.contentType};base64,${image.bytes.toString("base64")}`;

/**
 * Returns the generated image as base64 (JPEG). Photos of what the logo goes on are sent ahead of the
 * logo: the customer's own item (needed for a customer-item spec), or the garment we would supply.
 */
export async function generateMockup(
  logo: SourceImage,
  spec: MockupSpec,
  photos: readonly SourceImage[] = [],
  /** The request this preview belongs to, for the spend page. */
  quoteId: string | null = null,
): Promise<string> {
  if (spec.kind === "customer-item" && photos.length === 0) throw new Error("Item photo is required for a customer-item preview");
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  const model = process.env.OPENAI_IMAGE_MODEL;

  const response = await fetch(OPENAI_IMAGES_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      // No model set means OpenAI's current default image model.
      ...(model ? { model } : {}),
      images: [
        ...photos.map((photo) => ({ image_url: dataUrl(photo) })),
        { image_url: dataUrl(logo) },
      ],
      prompt: buildMockupPrompt(spec, photos.length),
      size: "1024x1024",
      quality: "medium",
      output_format: "jpeg",
      n: 1,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(await describeOpenAiError(response));

  const payload = (await response.json()) as { data?: Array<{ b64_json?: string }> };
  // OpenAI has charged for this call whatever happens next, so record it first.
  await recordImageUsage(quoteId, model ?? "OpenAI default image model", readImageUsage(payload));
  const image = payload.data?.[0]?.b64_json;
  if (!image || !/^[A-Za-z0-9+/=]+$/.test(image)) throw new Error("Image response was empty or malformed");
  return image;
}
