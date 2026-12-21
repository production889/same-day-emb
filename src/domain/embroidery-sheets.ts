import {
  BLANK_COSTS,
  BULK_MIN_QUANTITY,
  MARKUP_PERCENT,
  STITCHING_COSTS,
  TYPICAL_STITCHES,
  type Cost,
} from "@/config/embroidery-costs";
import { OWN_ITEM_PRICES, QUANTITY_TIERS, type ProductCategory } from "@/config/pricing";

/**
 * The bulk and personalized embroidery price sheets, worked out from the owner's costs and markups in
 * src/config/embroidery-costs.ts. Pure code: no model output reaches these numbers. A price is null while
 * any cost or markup it needs is missing.
 */

export type SupplyCategory = Exclude<ProductCategory, "other">;
export type SheetSpot = "left-chest" | "large-back" | "hat-front" | "other-single";

const SPOT_STITCHES: Record<SheetSpot, keyof typeof TYPICAL_STITCHES> = {
  "left-chest": "leftChest",
  "large-back": "largeBack",
  "hat-front": "hatFront",
  "other-single": "otherSingle",
};

/** Rounds up to the next 25 cents, so a price never comes out below cost plus markup. */
function upToQuarter(value: number): number {
  return Math.ceil(Math.round(value * 400) / 100) / 4;
}

function cents(value: number): number {
  return Math.round(value * 100) / 100;
}

function withMarkup(cost: Cost, markupPercent: number | null): number | null {
  if (cost === null || markupPercent === null) return null;
  return upToQuarter(cost * (1 + markupPercent / 100));
}

/** Stitching, labor and supplies for one piece with one design in this spot. */
export function stitchingCostEach(spot: SheetSpot): Cost {
  const stitches = TYPICAL_STITCHES[SPOT_STITCHES[spot]];
  const { perThousandStitches, laborEach, suppliesEach } = STITCHING_COSTS;
  if (stitches === null || perThousandStitches === null || laborEach === null || suppliesEach === null) return null;
  return cents((stitches / 1000) * perThousandStitches + laborEach + suppliesEach);
}

/** Blank plus stitching for one garment we supply. */
export function garmentCostEach(category: SupplyCategory, spot: SheetSpot): Cost {
  const blank = BLANK_COSTS[category].costEach;
  const stitching = stitchingCostEach(spot);
  return blank === null || stitching === null ? null : cents(blank + stitching);
}

/** Stitching plus handling for one item the customer brings. */
export function customerItemCostEach(spot: SheetSpot): Cost {
  const stitching = stitchingCostEach(spot);
  const handling = STITCHING_COSTS.customerItemHandlingEach;
  return stitching === null || handling === null ? null : cents(stitching + handling);
}

/** The bulk markup for this quantity, or null below the bulk minimum. */
function bulkMarkup(quantity: number): number | null {
  if (quantity < BULK_MIN_QUANTITY) return null;
  let index = -1;
  QUANTITY_TIERS.forEach((minimum, position) => {
    if (minimum >= BULK_MIN_QUANTITY && quantity >= minimum) index = position;
  });
  const first = QUANTITY_TIERS.findIndex((minimum) => minimum >= BULK_MIN_QUANTITY);
  return index < 0 ? null : (MARKUP_PERCENT.bulk[index - first] ?? null);
}

/**
 * Price each for a garment we supply, before setup and rush: from the bulk sheet at 12 pieces and up, from
 * the personalized sheet below that. Null while a cost or markup it needs is missing.
 */
export function garmentPriceEach(category: SupplyCategory, spot: SheetSpot, quantity: number): number | null {
  if (!Number.isInteger(quantity) || quantity <= 0) return null;
  const markup = quantity >= BULK_MIN_QUANTITY ? bulkMarkup(quantity) : MARKUP_PERCENT.personalized;
  return withMarkup(garmentCostEach(category, spot), markup);
}

/** Price each for an item the customer brings, before setup. Null while a cost or markup it needs is missing. */
export function customerItemPriceEach(spot: SheetSpot): number | null {
  return withMarkup(customerItemCostEach(spot), MARKUP_PERCENT.customerItems);
}

export interface SheetCell {
  minQuantity: number;
  costEach: Cost;
  priceEach: number | null;
}

export interface BulkSheetRow {
  category: SupplyCategory;
  style: string;
  spot: SheetSpot;
  tiers: SheetCell[];
}

/** The spot each garment's standard price assumes: the hat front for hats, the left chest for the rest. */
export function standardSpot(category: SupplyCategory): SheetSpot {
  return category === "hats" ? "hat-front" : "left-chest";
}

const CATEGORIES = Object.keys(BLANK_COSTS) as SupplyCategory[];

/** Bulk embroidery: each garment we supply, one standard design, at every tier from 12 pieces up. */
export function bulkSheet(): BulkSheetRow[] {
  const tiers = QUANTITY_TIERS.filter((minimum) => minimum >= BULK_MIN_QUANTITY);
  return CATEGORIES.map((category) => {
    const spot = standardSpot(category);
    return {
      category,
      style: BLANK_COSTS[category].style,
      spot,
      tiers: tiers.map((minQuantity) => ({
        minQuantity,
        costEach: garmentCostEach(category, spot),
        priceEach: garmentPriceEach(category, spot, minQuantity),
      })),
    };
  });
}

export interface PersonalizedSheet {
  /** One-off custom items: 1 to 11 pieces of a garment we supply. */
  garments: Array<{ category: SupplyCategory; style: string; spot: SheetSpot; costEach: Cost; priceEach: number | null }>;
  /** Items the customer brings. `fixed` rows are the owner's set prices and always win over the cost sheet. */
  customerItems: Array<{ job: string; spot: SheetSpot | null; costEach: Cost; priceEach: number | null; fixed: boolean }>;
}

/** Personalized embroidery: one-off garments we supply, and items the customer brings. */
export function personalizedSheet(): PersonalizedSheet {
  return {
    garments: CATEGORIES.map((category) => {
      const spot = standardSpot(category);
      return { category, style: BLANK_COSTS[category].style, spot, costEach: garmentCostEach(category, spot), priceEach: garmentPriceEach(category, spot, 1) };
    }),
    customerItems: [
      { job: "Sash or stole", spot: null, costEach: null, priceEach: OWN_ITEM_PRICES.sash, fixed: true },
      { job: "Shirt or polo, left chest", spot: "left-chest", costEach: customerItemCostEach("left-chest"), priceEach: OWN_ITEM_PRICES.shirtLeftChest, fixed: true },
      { job: "Shirt or sweatshirt, large back", spot: "large-back", costEach: customerItemCostEach("large-back"), priceEach: OWN_ITEM_PRICES.largeBack, fixed: true },
      { job: "Hat front", spot: "hat-front", costEach: customerItemCostEach("hat-front"), priceEach: customerItemPriceEach("hat-front"), fixed: false },
      { job: "Any other item, one design", spot: "other-single", costEach: customerItemCostEach("other-single"), priceEach: customerItemPriceEach("other-single"), fixed: false },
    ],
  };
}

/** The costs and markups still missing, in plain words, for the owner's list. */
export function missingCosts(): string[] {
  const missing: string[] = [];
  for (const category of CATEGORIES) {
    if (BLANK_COSTS[category].costEach === null) missing.push(`blank cost: ${BLANK_COSTS[category].style}`);
  }
  const labels: Record<keyof typeof STITCHING_COSTS, string> = {
    perThousandStitches: "cost per 1,000 stitches",
    laborEach: "labor per piece",
    suppliesEach: "supplies per piece",
    customerItemHandlingEach: "handling per customer item",
  };
  for (const [key, value] of Object.entries(STITCHING_COSTS)) {
    if (value === null) missing.push(labels[key as keyof typeof STITCHING_COSTS]);
  }
  for (const [key, value] of Object.entries(TYPICAL_STITCHES)) {
    if (value === null) missing.push(`typical stitches: ${key}`);
  }
  const tierNames = QUANTITY_TIERS.filter((minimum) => minimum >= BULK_MIN_QUANTITY).map((minimum) => `${minimum}+`);
  MARKUP_PERCENT.bulk.forEach((value, index) => {
    if (value === null) missing.push(`bulk markup ${tierNames[index]}`);
  });
  if (MARKUP_PERCENT.personalized === null) missing.push("personalized markup");
  if (MARKUP_PERCENT.customerItems === null) missing.push("customer item markup");
  return missing;
}
