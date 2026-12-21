import { RATE_CARD, type ProductCategory } from "@/config/pricing";
import { PRODUCTS, type Product, type ProductKey } from "@/config/products";
import { plainMockupWords, type MockupItem } from "@/domain/text-mockups";

/** Which S&S products to show a customer by text, and the words that go with the pictures. */

/** Most product pictures sent for one request. */
export const MAX_PRODUCT_PICTURES = 10;

const CATEGORY_WORDS: Partial<Record<ProductCategory, string>> = { tshirts: "T-shirts", hats: "Hats", hoodies: "Hoodies" };

export const productName = (product: Product): string => `${product.brand} ${product.style}`;
export const productByKey = (key: string | null): Product | null => PRODUCTS.find((product) => product.key === key) ?? null;
export const productsFor = (category: ProductCategory): Product[] => PRODUCTS.filter((product) => product.category === category);

/** The product the customer picked for an item, if it is one of that kind. */
export function pickedProduct(item: Pick<MockupItem, "category" | "product">): Product | null {
  const product = productByKey(item.product);
  return product?.category === item.category ? product : null;
}

/** The rate card prices one style per category. Anything else the customer picks is priced by the owner. */
export function isPricedByRateCard(product: Product): boolean {
  return RATE_CARD[product.category].suggestedStyle.startsWith(`${productName(product)} `);
}

const words = (name: string): string[] => name.toLowerCase().replace(/grey/g, "gray").split(/[^a-z0-9]+/).filter(Boolean);

/** S&S's name for the color a customer asked for, such as "Royal" for "royal blue". Null when nothing matches. */
export function matchColor(wanted: string, names: readonly string[]): string | null {
  const asked = words(wanted);
  if (asked.length === 0) return null;
  const options = names.map((name) => ({ name, parts: words(name) })).filter((option) => option.parts.length > 0);
  const holdsAll = options.filter((option) => asked.every((word) => option.parts.includes(word))).sort((a, b) => a.parts.length - b.parts.length);
  if (holdsAll[0]) return holdsAll[0].name;
  const within = options.filter((option) => option.parts.every((word) => asked.includes(word))).sort((a, b) => b.parts.length - a.parts.length);
  return within[0]?.name ?? null;
}

/** The color shown before the customer has picked one. */
export const usualColor = (category: ProductCategory): string => (category === "hats" ? "black" : "white");

/** One product to look up at S&S. */
export interface ProductToShow {
  key: ProductKey;
  /** The customer's color, in plain words. Null when they have not said one. */
  color: string | null;
}

/** The products that fit the order: the one picked for an item, or every one we carry of that kind. */
export function productsToShow(items: readonly MockupItem[]): ProductToShow[] {
  const shown = new Map<ProductKey, ProductToShow>();
  for (const item of items) {
    const picked = pickedProduct(item);
    for (const product of picked === null ? productsFor(item.category) : [picked]) {
      if (!shown.has(product.key)) shown.set(product.key, { key: product.key, color: plainMockupWords(item.color, 40) });
    }
  }
  return [...shown.values()];
}

/** A product with the S&S photo that will be sent. */
export interface FoundProduct extends ProductToShow {
  /** S&S's description, such as "Heavy Cotton T-Shirt". */
  title: string;
  /** S&S's name for the color in the photo. */
  colorName: string;
  /** False when S&S has nothing like the color the customer asked for. */
  colorMatched: boolean;
}

/** How a picture already sent is remembered. */
export const shownMark = (product: Pick<FoundProduct, "key" | "colorName">): string => `${product.key}:${product.colorName}`;

/** The part of the AI's text that goes with the product pictures, numbered in the order they are sent. */
export function productsText(products: readonly FoundProduct[]): string {
  const line = (found: FoundProduct) => {
    const product = productByKey(found.key);
    const title = found.title.replace(/[™®]/g, "").trim().slice(0, 60);
    return `${product === null ? "" : productName(product)}${title === "" ? "" : ` (${title})`} in ${found.colorName}`;
  };
  const missing = [...new Set(products.filter((found) => !found.colorMatched && found.color !== null).map((found) => found.color))];
  const note = missing.length === 0 ? "" : `I don't have a picture in ${missing.join(" or ")}. Our team will check that color for you.`;
  const [only] = products;
  if (products.length === 1 && only) return [`Here's the ${line(only)}.`, note].filter(Boolean).join(" ");

  const categories = [...new Set(products.map((found) => productByKey(found.key)?.category))];
  let number = 0;
  const lists = categories.flatMap((category) => [
    ...(categories.length > 1 && category ? [`${CATEGORY_WORDS[category] ?? "Others"}:`] : []),
    ...products.filter((found) => productByKey(found.key)?.category === category).map((found) => `${(number += 1)}. ${line(found)}`),
  ]);
  return ["Here are some we can get for you:", ...lists, note, categories.length > 1 ? "Which ones do you like?" : "Which one do you like?"].filter(Boolean).join("\n");
}
