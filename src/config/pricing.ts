/**
 * Starter rate card — EDIT THESE NUMBERS.
 *
 * Drafted in November 2026 from public competitor pricing (4imprint embroidered
 * polos, Rush Order Tees, Custom Ink and Printful hats, published DTF tee
 * prices). Every price is per piece, all-in: blank garment plus one decoration
 * location, standard turnaround. The rush surcharges and the hoodie row had no
 * good public source and are placeholders.
 *
 * The intake chat never invents a price. Code looks the price up here, shows it
 * to the customer as a starting estimate, and the owner approves or rejects
 * every quote.
 */

export const PRODUCT_CATEGORIES = ["tshirts", "performance-tees", "polos", "hats", "hoodies", "other"] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

/** Quantity tiers: the price applies from `minQuantity` up to the next tier. */
export const QUANTITY_TIERS = [1, 12, 24, 48, 72, 144] as const;

type TierPrices = readonly [number, number, number, number, number, number];

export interface CategoryRates {
  /** Garment the estimate assumes, shown to the customer as a suggestion. */
  suggestedStyle: string;
  embroidery: TierPrices | null;
  dtf: TierPrices | null;
}

//                                                    1-11   12+    24+    48+    72+    144+
export const RATE_CARD: Record<Exclude<ProductCategory, "other">, CategoryRates> = {
  tshirts: {
    suggestedStyle: "Gildan 5000 Heavy Cotton Tee",
    embroidery: /* left chest */ [24.0, 19.0, 17.0, 15.0, 14.0, 12.5],
    dtf: /*        one location */ [24.0, 18.0, 15.0, 12.5, 11.0, 9.5],
  },
  "performance-tees": {
    suggestedStyle: "Sport-Tek ST350 Competitor Tee",
    embroidery: [26.0, 21.0, 19.0, 17.0, 16.0, 14.5],
    dtf: [26.0, 20.0, 17.0, 14.5, 13.0, 11.5],
  },
  polos: {
    suggestedStyle: "Port Authority K500 Silk Touch Polo",
    embroidery: [36.0, 29.0, 26.0, 23.0, 21.0, 19.0],
    dtf: [34.0, 27.0, 24.0, 21.0, 19.0, 17.0],
  },
  hats: {
    // Placeholder style: confirm the cap you actually stock.
    suggestedStyle: "Richardson 112 Trucker Cap",
    embroidery: [30.0, 25.0, 22.0, 19.5, 18.0, 16.5],
    dtf: null, // hats are quoted by hand unless embroidered
  },
  hoodies: {
    // Placeholder style and prices: no public source was used for this row.
    suggestedStyle: "Gildan 18500 Heavy Blend Hoodie",
    embroidery: [48.0, 40.0, 36.0, 33.0, 31.0, 28.0],
    dtf: [48.0, 40.0, 36.0, 33.0, 31.0, 28.0],
  },
};

/**
 * Embroidery on garments we supply: the garment's cost plus GARMENT_MARKUP_PERCENT, plus a flat amount per
 * piece by quantity, for one left-chest or hat-front logo. From 12 pieces up the flat amounts are what the
 * owner charged above cost in 2025-2026 (DecoNetwork export, 608 orders); the 1, 2-4 and 5-11 steps and the
 * markup were raised at the owner's choice (2026-12-21). Logo setup works as for every order (SETUP_FEE).
 */
export const GARMENT_MARKUP_PERCENT = 15;
export const SUPPLIED_EMBROIDERY_SHEET: ReadonlyArray<{ minQuantity: number; each: number }> = [
  { minQuantity: 1, each: 20 },
  { minQuantity: 2, each: 16 },
  { minQuantity: 5, each: 14 },
  { minQuantity: 12, each: 12 },
  { minQuantity: 24, each: 10.5 },
  { minQuantity: 48, each: 9.5 },
  { minQuantity: 144, each: 7.75 },
];

/**
 * What the suggested style in RATE_CARD costs the shop from SanMar or S&S, per piece, as the owner last paid
 * (DecoNetwork export, 2026). UPDATE when supplier prices change. A category without a cost keeps the rate card.
 */
export const GARMENT_COSTS: Partial<Record<Exclude<ProductCategory, "other">, number>> = {
  tshirts: 3.74, // Gildan 5000
  "performance-tees": 5.13, // Sport-Tek ST350
  polos: 12.04, // Port Authority K500
  hats: 6.75, // Richardson 112
  hoodies: 14.76, // Gildan 18500
};

/**
 * One-time embroidery setup, at any quantity. Set by the owner (2026-12-18). Charged only for a logo or
 * artwork that has to be digitized; names, words and numbers typed on a computer have no setup (owner,
 * 2026-12-21). A company sees it as its own line. Anyone else gets one price with the setup already in it.
 */
export const SETUP_FEE = 50;

/**
 * The two embroidery-only price sheets for items the customer brings, one small design (up to left-chest
 * size). Set by the owner (2026-12-21), worked out from what the shop charged in person 2024 to 2026.
 *
 * Personalized gift: one all-in price, never a setup line. A logo's first piece carries the setup.
 */
export const GIFT_SHEET = {
  text: { first: 25, eachAfter: 20 },
  logo: { first: 50, eachAfter: 25 },
} as const;

/**
 * Small business: embroidery per piece by quantity, plus SETUP_FEE once for a logo (none for text).
 * Each step applies from its minimum quantity up.
 */
export const BUSINESS_SHEET: ReadonlyArray<{ minQuantity: number; each: number }> = [
  { minQuantity: 1, each: 35 },
  { minQuantity: 2, each: 25 },
  { minQuantity: 5, each: 20 },
  { minQuantity: 12, each: 12 },
  { minQuantity: 24, each: 10 },
  { minQuantity: 48, each: 8 },
  { minQuantity: 144, each: 7 },
];

/**
 * Embroidery on items the customer brings, per piece. Set by the owner (2026-12-18). There is no price here
 * for anything else they bring (jackets, bags, hats, other spots, DTF): the owner prices those.
 */
export const OWN_ITEM_PRICES = {
  /** A sash: one flat price, never a setup fee. Stoles use STOLE_SHEET instead. */
  sash: 40,
  /** One left-chest logo on a shirt or polo, plus the setup fee. Used by order-pricing; the chat uses the sheets above. */
  shirtLeftChest: 15,
  /** One large back design, about 10 inches wide, on a shirt or sweatshirt, plus the setup fee. */
  largeBack: 55,
} as const;

/**
 * Stole embroidery, from the owner's printed "Stole Embroidery Pricing" sheet (photo, 2026-12-29), for stoles
 * only: a sash keeps OWN_ITEM_PRICES.sash and the hidden rush. Each placement on a stole is priced on its own and the stole's price is the
 * sum. The sheet gives no quantity tiers, no setup fee and no price for a stole itself, so none is added here.
 */
export const STOLE_SHEET = {
  /** "$25 per text placement. For single words, initials, years, or short text." */
  text: { each: 25, label: "Text (single placement)", note: "For single words, initials, years, or short text." },
  /** "$40 long text phrase. For long phrases or sentences running vertically down the stole." */
  longText: { each: 40, label: "Long text (vertical phrase)", note: "For long phrases or sentences running vertically down the stole." },
  /** "$45 per logo. For embroidered logos or custom emblems." */
  logo: { each: 45, label: "Logo (embroidered)", note: "For embroidered logos or custom emblems." },
} as const;
export type StolePlacementKind = keyof typeof STOLE_SHEET;

/**
 * The sheet's rush options, word for word. Not applied by code: the $50 fee does not say whether it is per
 * stole or per order, and the two options overlap on the same day. A stole needed within
 * STOLE_RUSH_BUSINESS_DAYS business days gets no automatic price; the owner prices it.
 */
export const STOLE_RUSH_OPTIONS = [
  { title: "Same day", charge: "100% mark up", condition: "If needed same day." },
  { title: "Within 5 business days", charge: "$50 rush fee", condition: "If needed by within 5 business days." },
] as const;
export const STOLE_RUSH_BUSINESS_DAYS = 5;

/** Used by order-pricing only. The chat prices rush on customers' own items with OWN_ITEM_RUSH below. */
export const OWN_ITEM_RUSH_DAYS = 3;

/**
 * One large design on the back of a jacket the customer brings, per piece by quantity, plus SETUP_FEE once
 * for a logo. The owner set $100 for one (about $150 with setup, 2026-12-21). The steps below one piece
 * are a DRAFT for the owner to confirm. Stitch count can move the final price; the owner approves it.
 */
export const JACKET_BACK_SHEET: ReadonlyArray<{ minQuantity: number; each: number }> = [
  { minQuantity: 1, each: 100 },
  { minQuantity: 2, each: 85 },
  { minQuantity: 5, each: 70 },
  { minQuantity: 12, each: 55 },
  { minQuantity: 24, each: 45 },
  { minQuantity: 48, each: 40 },
];

/**
 * Rush on items the customer brings, by business days (Monday to Friday) from today to the in-hands date.
 * The owner set 50% for same day, stepping down to 5 business days (2026-12-21); the steps between are a
 * DRAFT. It is built into the price and never shown or named to the customer. Setup is not rushed.
 */
export const OWN_ITEM_RUSH: ReadonlyArray<{ maxBusinessDays: number; percent: number }> = [
  { maxBusinessDays: 0, percent: 50 },
  { maxBusinessDays: 1, percent: 40 },
  { maxBusinessDays: 2, percent: 30 },
  { maxBusinessDays: 3, percent: 20 },
  { maxBusinessDays: 4, percent: 15 },
  { maxBusinessDays: 5, percent: 10 },
];

/**
 * Rush surcharge by days between today and the in-hands date.
 * PLACEHOLDERS: set these to what you actually charge.
 */
export const RUSH_SURCHARGES: ReadonlyArray<{ maxDaysOut: number; percent: number; label: string }> = [
  { maxDaysOut: 1, percent: 50, label: "Same-day or next-day rush" },
  { maxDaysOut: 3, percent: 25, label: "2 to 3 day rush" },
  { maxDaysOut: 6, percent: 10, label: "4 to 6 day rush" },
];

/** The estimate is shown as a range: the card price up to this much above it. */
export const ESTIMATE_RANGE_PERCENT = 15;

/** Time zone used to decide what "today" is for rush pricing. */
export const BUSINESS_TIME_ZONE = "America/Los_Angeles";

/**
 * Sales tax added to a quote at approval, as a fraction. Set by the owner (8.75%, 2026-12-06). It is
 * charged on the items and the setup fee, not on shipping, and the owner can untick it on any quote.
 */
export const SALES_TAX_RATE = 0.0875;
