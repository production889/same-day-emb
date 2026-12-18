import type { ProductCategory } from "@/config/pricing";
import { PRODUCTS, type ProductKey } from "@/config/products";
import type { DecorationMethod } from "@/domain/project";
import type { MockupSpec } from "@/server/ai/mockup";

/**
 * Which mockups to draw for a customer who texts their logo. The model says what is being ordered; this
 * code decides what is drawn, so a chatty conversation can't run up the image bill.
 */

/** What a texted picture shows. */
export const PICTURE_KINDS = ["logo", "item", "other"] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];

export interface TextedPicture {
  id: string;
  contentType: string;
  /** Null when the picture could not be read. */
  kind: PictureKind | null;
}

/** One kind of item in the order, as the model understood it. */
export interface MockupItem {
  category: ProductCategory;
  color: string | null;
  placement: string | null;
  method: DecorationMethod | null;
  /** The S&S product they picked, from src/config/products.ts. */
  product: ProductKey | null;
  /** The customer's latest text makes the mockup they already have wrong. */
  changed: boolean;
}

/** A mockup already asked for: what it shows and which pictures it was drawn from. */
export interface DoneMockup {
  target: string;
  source: string;
}

export interface WantedMockup extends DoneMockup {
  logoId: string;
  itemId: string | null;
  spec: MockupSpec;
  /** The S&S product it is drawn on. Null for a customer's own item, or a kind we have no photos of. */
  product: ProductKey | null;
  /** The color we drew when the customer had not picked one yet. */
  assumedColor: string | null;
}

/** Most mockups drawn for one request. */
export const MAX_TEXT_MOCKUPS = 6;
/** Different items in one order that get their own mockup. */
export const MAX_MOCKUP_ITEMS = 2;

/** The image model takes these; a GIF can't be drawn from. */
const DRAWABLE = new Set(["image/png", "image/jpeg", "image/webp"]);

/** Customer words that go into the image prompt: plain words only. */
export function plainMockupWords(value: string | null, max = 60): string | null {
  const trimmed = value?.replace(/\s+/g, " ").trim() ?? "";
  return trimmed !== "" && trimmed.length <= max && /^[A-Za-z0-9 ,/&'-]+$/.test(trimmed) ? trimmed : null;
}

export function planMockups(input: {
  items: readonly MockupItem[];
  ownItems: boolean;
  /** Pictures the customer texted for this request, oldest first. */
  pictures: readonly TextedPicture[];
  done: readonly DoneMockup[];
}): WantedMockup[] {
  const { ownItems, done } = input;
  const drawable = input.pictures.filter((picture) => DRAWABLE.has(picture.contentType));
  // A picture that could not be read is most likely the logo we asked for, unless they also send photos of their own item.
  const logo = drawable.findLast((picture) => picture.kind === "logo" || (picture.kind === null && !ownItems));
  if (logo === undefined) return [];

  const wanted: WantedMockup[] = [];
  const add = (target: string, source: string, changed: boolean, mockup: Pick<WantedMockup, "itemId" | "spec" | "assumedColor" | "product">) => {
    if (done.length + wanted.length >= MAX_TEXT_MOCKUPS || wanted.some((other) => other.target === target)) return;
    const latest = done.findLast((other) => other.target === target);
    if (latest === undefined || latest.source !== source || changed) wanted.push({ target, source, logoId: logo.id, ...mockup });
  };

  if (ownItems) {
    const photo = drawable.findLast((picture) => picture.kind === "item");
    const item = input.items[0];
    const placement = plainMockupWords(item?.placement ?? null);
    if (photo === undefined || item === undefined || placement === null) return [];
    add("own-item", `${logo.id}:${photo.id}`, item.changed, { itemId: photo.id, spec: { kind: "customer-item", placement, method: item.method }, assumedColor: null, product: null });
    return wanted;
  }

  for (const item of input.items.slice(0, MAX_MOCKUP_ITEMS)) {
    if (item.category === "other") continue;
    const picked = plainMockupWords(item.color, 40);
    const color = picked ?? (item.category === "hats" ? "black" : "white");
    const offered = PRODUCTS.filter((product) => product.category === item.category);
    const usual = offered[0]?.key ?? null;
    const product = offered.find((option) => option.key === item.product)?.key ?? usual;
    // Picking another product than the one already drawn makes a new mockup.
    add(item.category, product === usual ? logo.id : `${logo.id}:${product}`, item.changed, {
      itemId: null,
      spec: { kind: "our-garment", category: item.category, color, placement: plainMockupWords(item.placement), method: item.method },
      assumedColor: picked === null ? color : null,
      product,
    });
  }
  return wanted;
}

/** Added under the AI's reply when a mockup is being drawn. */
export const MOCKUP_COMING = "I'm making a mockup with your logo now. It should reach you here in a couple of minutes.";
export const MOCKUP_FAILED = "I couldn't make your mockup just now. Our team will send you a proof instead.";

/** The text that goes with the finished pictures. */
export function mockupText(drawn: ReadonlyArray<Pick<WantedMockup, "assumedColor"> & { shownOn?: string | null }>): string {
  const products = [...new Set(drawn.flatMap((mockup) => mockup.shownOn ?? []))];
  const colors = [...new Set(drawn.flatMap((mockup) => (mockup.assumedColor === null ? [] : [mockup.assumedColor])))];
  return [
    drawn.length > 1 ? "Here are your mockups!" : "Here's your mockup!",
    products.length > 0 ? `Shown on the ${products.join(" and the ")}.` : "",
    colors.length > 0 ? `I used ${colors.join(" and ")} since you haven't picked a color yet.` : "",
    "It's an AI preview, so small details may be off. Our team confirms the final proof with you. Want anything changed?",
  ]
    .filter(Boolean)
    .join(" ");
}
