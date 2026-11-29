import "server-only";

import type { ProductCategory } from "@/config/pricing";
import type { DecorationMethod } from "@/domain/project";

import { describeOpenAiError } from "./intake-agent";

/**
 * AI preview mockups: sends the customer's logo to OpenAI's image model and
 * asks for a product photo with the logo applied. The result is a sales
 * preview only. Image models can redraw a logo slightly, so the customer is
 * told it is approximate and the team confirms the final proof.
 */

export interface MockupSpec {
  category: Exclude<ProductCategory, "other">;
  color: string;
  placement: string | null;
  method: DecorationMethod | null;
}

const OPENAI_IMAGES_URL = `${process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1"}/images/edits`;
const REQUEST_TIMEOUT_MS = 150_000;

const GARMENT_LABELS: Record<MockupSpec["category"], string> = {
  tshirts: "crew neck cotton t-shirt",
  "performance-tees": "athletic performance t-shirt",
  polos: "short sleeve polo shirt",
  hats: "structured six-panel baseball cap",
  hoodies: "pullover hoodie",
};

export function buildMockupPrompt(spec: MockupSpec): string {
  const garment = GARMENT_LABELS[spec.category];
  const placement = spec.placement ?? (spec.category === "hats" ? "front panel" : "left chest");
  const method = spec.method ?? (spec.category === "hats" || spec.category === "polos" ? "embroidery" : "dtf");
  const decoration =
    method === "embroidery"
      ? "as embroidery, stitched with visible thread texture"
      : "as a flat, full-color printed transfer";

  return [
    `Create a photorealistic product mockup photo of one ${spec.color} ${garment}, front view, centered on a plain light gray studio background with soft, even lighting.`,
    `Apply the logo from the provided image ${decoration}, on the ${placement}, at a realistic size for that placement.`,
    "Reproduce the logo exactly as provided: the same shapes, letters, spelling, proportions and colors. Do not add, remove, redraw or restyle any part of it.",
    "No other text, logos, brand labels, watermarks, people or props.",
  ].join(" ");
}

/** Returns the generated image as base64 (JPEG). */
export async function generateMockup(logoPngBase64: string, spec: MockupSpec): Promise<string> {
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
      images: [{ image_url: `data:image/png;base64,${logoPngBase64}` }],
      prompt: buildMockupPrompt(spec),
      size: "1024x1024",
      quality: "medium",
      output_format: "jpeg",
      n: 1,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(await describeOpenAiError(response));

  const payload = (await response.json()) as { data?: Array<{ b64_json?: string }> };
  const image = payload.data?.[0]?.b64_json;
  if (!image || !/^[A-Za-z0-9+/=]+$/.test(image)) throw new Error("Image response was empty or malformed");
  return image;
}
