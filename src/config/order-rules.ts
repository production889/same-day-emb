/**
 * Rules for line-item order pricing and staff review (docs/ORDER_STATE.md). The prices themselves stay in
 * src/config/pricing.ts; this file says which of them the owner has verified and when a person must look.
 *
 * Until the owner confirms a rule group, estimates that use it are labelled unverified and can never be a
 * final automatic price. Changing anything here means bumping ORDER_RULES_VERSION, which is stored with
 * every estimate.
 */

export const ORDER_RULES_VERSION = "2026-12-20.1";

/**
 * Master switch for automatic final prices. Off: every estimate is a starting price for the owner to
 * approve, as today. Turning it on is the owner's decision, after shadow comparison against staff quotes.
 */
export const AUTO_FINAL_PRICING_ENABLED = false;

/** Which rule groups the owner has confirmed. Dates are when they set them. */
export const RULE_VERIFICATION = {
  /** RATE_CARD tiers were drafted from competitor pricing (Nov 2026); hoodies are placeholders. */
  rateCard: { verified: false, note: "drafted from public competitor pricing; hoodie row is a placeholder" },
  /** SETUP_FEE $50, set by the owner 2026-12-18. */
  setupFee: { verified: true, note: "set by the owner 2026-12-18" },
  /** OWN_ITEM_PRICES, set by the owner 2026-12-18. */
  ownItemPrices: { verified: true, note: "set by the owner 2026-12-18" },
  /** RUSH_SURCHARGES are marked as placeholders in src/config/pricing.ts. */
  rush: { verified: false, note: "placeholder percentages" },
  /** SALES_TAX_RATE 8.75%, set by the owner 2026-12-06. */
  salesTax: { verified: true, note: "set by the owner 2026-12-06" },
} as const;

export type RuleGroup = keyof typeof RULE_VERIFICATION;

/**
 * Open questions for the owner, each with the assumption used meanwhile. An estimate that relies on one
 * of these lists it as an assumption.
 */
export const PRICING_ASSUMPTIONS = {
  /** Is the $50 setup charged once per order, once per design, or once per embroidered line? */
  setupBasis: "once-per-order" as "once-per-order" | "per-embroidered-line",
  /** Does a mixed order reach a quantity tier per line or by the order's total pieces? */
  tierBasis: "per-line" as "per-line" | "order-total",
};

/** When a person must review, whatever the rules say. Null means no limit has been set. */
export const REVIEW_THRESHOLDS = {
  /** Orders above this many pieces go to staff. */
  maxAutoPieces: null as number | null,
  /** A design in more spots than this on one item goes to staff (the rate card prices one spot). */
  maxAutoPlacements: 1,
};
