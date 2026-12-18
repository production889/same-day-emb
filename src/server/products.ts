import "server-only";

import { toGrid, type BlankGrid } from "@/domain/blanks";
import { matchColor, productByKey, productName, usualColor, type FoundProduct, type ProductToShow } from "@/domain/products";

import { fetchSsImage, isSsConfigured, searchStyles, styleSkus } from "./ssactivewear";

/** Finds the products in src/config/products.ts at S&S, with the photo of the color the customer asked for. */

/** S&S allows 60 requests a minute, so what it says about a product is kept for a while. */
const KEEP_MS = 30 * 60_000;

interface Loaded {
  title: string;
  colors: BlankGrid["colors"];
}

const kept = new Map<string, { at: number; value: Promise<Loaded | null> }>();

async function load(key: string): Promise<Loaded | null> {
  const product = productByKey(key);
  if (product === null) return null;
  const name = productName(product);
  const style = (await searchStyles(name)).find((found) => `${found.brandName} ${found.styleName}`.toLowerCase() === name.toLowerCase());
  if (!style) return null;
  // Only colors that are in stock and have a photo can be shown.
  const colors = toGrid(await styleSkus(style.styleID)).colors.filter((color) => color.totalQty > 0 && color.frontImage !== null);
  return { title: style.title, colors };
}

function loadKept(key: string): Promise<Loaded | null> {
  const saved = kept.get(key);
  if (saved && Date.now() - saved.at < KEEP_MS) return saved.value;
  const value = load(key);
  kept.set(key, { at: Date.now(), value });
  // A failed lookup, or a product S&S didn't have, is tried again next time.
  value.then((found) => found === null && kept.delete(key), () => kept.delete(key));
  return value;
}

export interface SsProduct extends FoundProduct {
  frontImage: string;
  backImage: string | null;
}

/** One product in the customer's color, or in the usual one when S&S has no such color. Null when it can't be shown. */
export async function findProduct(wanted: ProductToShow): Promise<SsProduct | null> {
  const product = productByKey(wanted.key);
  if (product === null || !isSsConfigured()) return null;
  const loaded = await loadKept(wanted.key);
  if (loaded === null) return null;
  const names = loaded.colors.map((color) => color.name);
  const matched = wanted.color === null ? null : matchColor(wanted.color, names);
  const colorName = matched ?? matchColor(usualColor(product.category), names) ?? names[0];
  const color = loaded.colors.find((option) => option.name === colorName);
  if (!color?.frontImage) return null;
  return { ...wanted, title: loaded.title, colorName: color.name, colorMatched: matched !== null, frontImage: color.frontImage, backImage: color.backImage };
}

export interface ProductPhoto {
  contentType: "image/png" | "image/jpeg";
  bytes: Buffer;
}

/** S&S names its photo sizes at the end: "_fm" is medium, "_fl" is large. */
export async function productPhoto(path: string): Promise<ProductPhoto | null> {
  const large = path.replace(/_fm(\.\w+)$/, "_fl$1");
  const photo = (await fetchSsImage(large)) ?? (large === path ? null : await fetchSsImage(path));
  return photo === null ? null : { contentType: photo.contentType === "image/png" ? "image/png" : "image/jpeg", bytes: Buffer.from(photo.bytes) };
}
