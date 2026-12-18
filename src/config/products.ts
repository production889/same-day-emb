import type { ProductCategory } from "./pricing";

/**
 * The S&S products the AI shows customers by text, with their pictures. Chosen by the owner (2026-12-18).
 * The brand and style must be spelled the way S&S spells them. The first one listed for a category is the
 * one mockups are drawn on until the customer picks. Photos, colors and stock come from S&S.
 */
export const PRODUCTS = [
  { key: "gildan-5000", brand: "Gildan", style: "5000", category: "tshirts" },
  { key: "comfort-colors-1717", brand: "Comfort Colors", style: "1717", category: "tshirts" },
  { key: "richardson-112", brand: "Richardson", style: "112", category: "hats" },
  { key: "yp-classics-6606", brand: "YP Classics", style: "6606", category: "hats" },
  { key: "gildan-18500", brand: "Gildan", style: "18500", category: "hoodies" },
] as const satisfies ReadonlyArray<{ key: string; brand: string; style: string; category: ProductCategory }>;

export type Product = (typeof PRODUCTS)[number];
export type ProductKey = Product["key"];
export const PRODUCT_KEYS = PRODUCTS.map((product) => product.key) as [ProductKey, ...ProductKey[]];
