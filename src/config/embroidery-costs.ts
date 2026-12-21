/**
 * The shop's own embroidery costs and markups — THE OWNER FILLS THESE IN.
 *
 * Two price sheets are worked out from them (src/domain/embroidery-sheets.ts):
 * - Bulk embroidery: 12 or more pieces of a garment we supply.
 * - Personalized embroidery: 1 to 11 pieces of a garment we supply (one-off custom items), and items the
 *   customer brings.
 *
 * Price each = cost each × (1 + markup), rounded up to the next 25 cents. Cost each is the blank (when we
 * supply it) plus stitching, labor and supplies. The $50 setup in src/config/pricing.ts is charged on top,
 * as today, and is meant to cover digitizing and machine setup, so it is not counted here as well.
 *
 * Every value starts as null: no cost or markup has been given yet. While any value a price needs is null,
 * that price falls back to the existing rate card in src/config/pricing.ts, so nothing changes for customers
 * until the owner fills a row in. Nothing here was guessed.
 */

import type { ProductCategory } from "./pricing";

/** Dollars, or null until the owner gives the number. */
export type Cost = number | null;

/**
 * What one blank costs the shop, per piece. Garments we supply only. The S&S account price for a style is
 * a good source: the site already reads it (`customerPrice`, src/server/ssactivewear.ts).
 */
export const BLANK_COSTS: Record<Exclude<ProductCategory, "other">, { style: string; costEach: Cost }> = {
  tshirts: { style: "Gildan 5000 Heavy Cotton Tee", costEach: null },
  "performance-tees": { style: "Sport-Tek ST350 Competitor Tee", costEach: null },
  polos: { style: "Port Authority K500 Silk Touch Polo", costEach: null },
  hats: { style: "Richardson 112 Trucker Cap", costEach: null },
  hoodies: { style: "Gildan 18500 Heavy Blend Hoodie", costEach: null },
};

/** The cost of stitching, per piece, whatever the item. */
export const STITCHING_COSTS = {
  /** Machine time and thread for every 1,000 stitches. */
  perThousandStitches: null as Cost,
  /** Hooping, trimming, checking and folding one piece. */
  laborEach: null as Cost,
  /** Backing, topping and other supplies for one piece. */
  suppliesEach: null as Cost,
  /** Extra handling for an item the customer brings: checking it in, the risk of damage. Null counts as unknown, not zero. */
  customerItemHandlingEach: null as Cost,
};

/** Stitches in a typical design for each spot. Null until the owner gives them. */
export const TYPICAL_STITCHES = {
  /** A small logo or name on the chest. */
  leftChest: null as number | null,
  /** One large design on the back, about 10 inches wide. */
  largeBack: null as number | null,
  /** The front of a hat. */
  hatFront: null as number | null,
  /** One design anywhere else, such as a sleeve. */
  otherSingle: null as number | null,
};

/**
 * Markup over cost, in percent (100 means the price is twice the cost). Bulk has one for each quantity
 * tier in src/config/pricing.ts from 12 up, so bigger orders can carry a smaller markup.
 */
export const MARKUP_PERCENT = {
  /** 12–23, 24–47, 48–71, 72–143, 144+ pieces. */
  bulk: [null, null, null, null, null] as [number | null, number | null, number | null, number | null, number | null],
  /** 1–11 pieces of a garment we supply. */
  personalized: null as number | null,
  /** Items the customer brings (except the owner's fixed prices in OWN_ITEM_PRICES, which always win). */
  customerItems: null as number | null,
};

/** Orders below this many pieces use the personalized sheet; this many and up use bulk. Matches the 12-piece tier. */
export const BULK_MIN_QUANTITY = 12;
