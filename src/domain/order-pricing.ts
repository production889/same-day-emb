import {
  AUTO_FINAL_PRICING_ENABLED,
  ORDER_RULES_VERSION,
  PRICING_ASSUMPTIONS,
  REVIEW_THRESHOLDS,
  RULE_VERIFICATION,
  type RuleGroup,
} from "@/config/order-rules";
import { ESTIMATE_RANGE_PERCENT, OWN_ITEM_PRICES, OWN_ITEM_RUSH_DAYS, QUANTITY_TIERS, RATE_CARD, RUSH_SURCHARGES, SALES_TAX_RATE, SETUP_FEE } from "@/config/pricing";
import { findConflicts, itemName, openQuestions, totalPieces, type Fact, type LineItem, type OrderState } from "@/domain/order-state";
import { tierIndex } from "@/domain/pricing";
import type { DecorationMethod } from "@/domain/project";
import { toCents } from "@/domain/quote-lines";

/**
 * Prices an order line by line from the shop's rate card (stage 2, docs/ORDER_STATE.md). Pure code: no
 * model output reaches these numbers, and a line no rule covers gets no price, only a reason for staff.
 *
 * Every estimate records the rules version, the order revision it was made for, its assumptions and why a
 * person must still look. With AUTO_FINAL_PRICING_ENABLED off (the default) nothing here is ever final.
 */

export type ReviewCode =
  | "missing-details"
  | "conflicting-details"
  | "summary-not-confirmed"
  | "style-not-in-rate-card"
  | "no-price-rule"
  | "too-many-placements"
  | "own-items-rush"
  | "over-piece-limit"
  | "unverified-rule"
  | "artwork-not-reviewed"
  | "timing-unconfirmed";

export interface ReviewReason {
  code: ReviewCode;
  itemId: string | null;
  detail: string;
}

export interface LinePrice {
  itemId: string;
  label: string;
  quantity: number;
  method: DecorationMethod;
  /** How the price was chosen, for staff: "polos, embroidery, 12+ tier". */
  basis: string;
  perPieceLow: number;
  perPieceHigh: number;
  lineLow: number;
  lineHigh: number;
  rushPercent: number;
  rules: RuleGroup[];
}

export interface UnpricedLine {
  itemId: string;
  label: string;
  reason: string;
}

export interface OrderEstimate {
  rulesVersion: string;
  computedAt: string;
  /** The order's pricingRevision when this was made; a newer revision makes it stale. */
  basedOnRevision: number;
  /** final: may be sent as the quote; indicative: a starting range; needs-staff: at least one line has no price. */
  kind: "final" | "indicative" | "needs-staff";
  lines: LinePrice[];
  unpriced: UnpricedLine[];
  setup: { amount: number; basis: string } | null;
  /** Items plus setup. Null while any line is unpriced. */
  subtotalLow: number | null;
  subtotalHigh: number | null;
  tax: { status: "estimated"; rate: number; low: number; high: number } | { status: "unknown"; note: string };
  /** Never a $0 that reads as free: pickup carries no delivery line, shipping is unknown until a rule exists. */
  delivery: { status: "pickup" } | { status: "unknown"; note: string };
  assumptions: string[];
  reviewReasons: ReviewReason[];
}

export interface PriceOptions {
  todayIso: string;
  /** ISO timestamp stored with the estimate. */
  now: string;
  /** Staff have checked the artwork (stitch count, complexity). */
  artworkReviewed?: boolean;
  /** checkTiming came back feasible. */
  timingConfirmed?: boolean;
}

/** Words that name a kind of garment, not a style, so "polo" or "hat" is not a request for a specific model. */
const GENERIC_WORDS = new Set(["a", "the", "shirt", "shirts", "tee", "tees", "t", "tshirt", "tshirts", "polo", "polos", "hat", "hats", "cap", "caps", "hoodie", "hoodies", "basic", "regular", "plain", "standard"]);

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** True when the customer's style is the rate card's style or just a generic word for the category. */
export function styleMatches(requested: string, suggested: string): boolean {
  const specific = words(requested).filter((word) => !GENERIC_WORDS.has(word));
  if (specific.length === 0) return true;
  const available = new Set(words(suggested));
  return specific.every((word) => available.has(word));
}

function known<T>(fact: Fact<T>): T | null {
  return fact.source === "default" ? null : fact.value;
}

function roundToQuarter(value: number): number {
  return Math.round(value * 4) / 4;
}

function daysOut(state: OrderState, todayIso: string): number | null {
  const latest = state.deadline.value?.latestAcceptable ?? null;
  if (latest === null) return null;
  return Math.round((Date.parse(`${latest}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000);
}

type LineOutcome = { price: Omit<LinePrice, "lineLow" | "lineHigh" | "perPieceHigh"> & { usesSetup: boolean }; assumptions: string[] } | { unpriced: string; code: ReviewCode };

function priceLine(item: LineItem, tierQuantity: number, days: number | null): LineOutcome {
  const quantity = item.quantity.value;
  const method = item.method.value;
  const supply = item.supply.value;
  const placements = item.placements.value?.length ?? 0;
  if (quantity === null || method === null || supply === null) return { unpriced: "quantity, method or who supplies the garment is not known yet", code: "missing-details" };
  if (placements > REVIEW_THRESHOLDS.maxAutoPlacements || item.designSpot.value === "multiple") {
    return { unpriced: "the design goes in more than one spot, which the rate card does not price", code: "too-many-placements" };
  }
  const rush = days === null || days < 0 ? undefined : RUSH_SURCHARGES.find((tier) => days <= tier.maxDaysOut);
  const rushPercent = rush?.percent ?? 0;

  if (supply === "customer") {
    if (days !== null && days <= OWN_ITEM_RUSH_DAYS) return { unpriced: `customer's own items needed within ${OWN_ITEM_RUSH_DAYS} days have no rush rule`, code: "own-items-rush" };
    const kind = item.ownItemKind.value;
    const spot = item.designSpot.value;
    if (kind === "sash") {
      return { price: { itemId: item.id, label: itemName(item), quantity, method: "embroidery", basis: "customer's sash, flat price", perPieceLow: OWN_ITEM_PRICES.sash, rushPercent: 0, rules: ["ownItemPrices"], usesSetup: false }, assumptions: [] };
    }
    // The stole sheet prices each text, long phrase and logo on a stole; the order record does not say which.
    if (kind === "stole") return { unpriced: "a stole is priced by what goes on it (text, long phrase or logo), which the order does not record", code: "no-price-rule" };
    if (method !== "embroidery") return { unpriced: "printing on the customer's own items has no price rule", code: "no-price-rule" };
    const base = kind === "shirt" && spot === "left-chest" ? OWN_ITEM_PRICES.shirtLeftChest : (kind === "shirt" || kind === "sweatshirt") && spot === "large-back" ? OWN_ITEM_PRICES.largeBack : null;
    if (base === null) return { unpriced: "no own-item price rule for this item and spot", code: "no-price-rule" };
    return { price: { itemId: item.id, label: itemName(item), quantity, method, basis: `customer's ${kind}, ${spot}`, perPieceLow: base, rushPercent: 0, rules: ["ownItemPrices"], usesSetup: true }, assumptions: [] };
  }

  const category = item.category.value;
  if (category === null || category === "other") return { unpriced: "the rate card has no row for this kind of item", code: "no-price-rule" };
  if (item.designSpot.value === "large-back") return { unpriced: "a large back design has no rate-card price", code: "too-many-placements" };
  const rates = RATE_CARD[category];
  const style = known(item.style);
  if (style !== null && !styleMatches(style, rates.suggestedStyle)) {
    return { unpriced: `"${style}" is not the style the rate card prices (${rates.suggestedStyle})`, code: "style-not-in-rate-card" };
  }
  const tier = tierIndex(tierQuantity);
  const base = rates[method]?.[tier];
  if (base === undefined) return { unpriced: `${method === "dtf" ? "DTF" : "embroidery"} on ${category} has no rate-card price`, code: "no-price-rule" };
  const assumptions = style === null ? [`${itemName(item)}: priced on the ${rates.suggestedStyle}, which the customer has not chosen`] : [];
  if (rushPercent > 0) assumptions.push(`${itemName(item)}: ${rush?.label} surcharge of ${rushPercent}% (placeholder rate)`);
  return {
    price: {
      itemId: item.id,
      label: itemName(item),
      quantity,
      method,
      basis: `${category}, ${method}, ${QUANTITY_TIERS[tier]}+ tier`,
      perPieceLow: roundToQuarter(base * (1 + rushPercent / 100)),
      rushPercent,
      rules: rushPercent > 0 ? ["rateCard", "rush"] : ["rateCard"],
      usesSetup: method === "embroidery",
    },
    assumptions,
  };
}

/** Prices the order as it stands. Never throws on missing data: missing data is a review reason. */
export function priceOrder(state: OrderState, options: PriceOptions): OrderEstimate {
  const reviewReasons: ReviewReason[] = [];
  const assumptions: string[] = [];
  const lines: LinePrice[] = [];
  const unpriced: UnpricedLine[] = [];
  const days = daysOut(state, options.todayIso);
  const pieces = totalPieces(state);
  let setupLines = 0;

  for (const item of state.items) {
    const tierQuantity = PRICING_ASSUMPTIONS.tierBasis === "order-total" && pieces !== null ? pieces : (item.quantity.value ?? 0);
    const outcome = priceLine(item, tierQuantity, days);
    if ("unpriced" in outcome) {
      unpriced.push({ itemId: item.id, label: itemName(item), reason: outcome.unpriced });
      reviewReasons.push({ code: outcome.code, itemId: item.id, detail: outcome.unpriced });
      continue;
    }
    const { usesSetup, ...price } = outcome.price;
    if (usesSetup) setupLines += 1;
    const perPieceHigh = roundToQuarter(price.perPieceLow * (1 + ESTIMATE_RANGE_PERCENT / 100));
    lines.push({ ...price, perPieceHigh, lineLow: cents(price.perPieceLow * price.quantity), lineHigh: cents(perPieceHigh * price.quantity) });
    assumptions.push(...outcome.assumptions);
  }

  let setup: OrderEstimate["setup"] = null;
  if (setupLines > 0) {
    const count = PRICING_ASSUMPTIONS.setupBasis === "per-embroidered-line" ? setupLines : 1;
    setup = { amount: SETUP_FEE * count, basis: count === 1 ? "one embroidery setup for the order" : `embroidery setup on ${count} lines` };
    if (setupLines > 1) assumptions.push(`Setup charged ${PRICING_ASSUMPTIONS.setupBasis === "per-embroidered-line" ? "per embroidered line" : "once for the order"}; the owner has not said which applies to several embroidered lines`);
  }
  if (state.items.length > 1) assumptions.push(`Quantity tiers are ${PRICING_ASSUMPTIONS.tierBasis === "per-line" ? "taken per line" : "taken from the order's total pieces"}; the owner has not confirmed this for mixed orders`);

  const allPriced = unpriced.length === 0 && lines.length > 0;
  const subtotalLow = allPriced ? sumCents(lines.map((line) => line.lineLow), setup?.amount ?? 0) : null;
  const subtotalHigh = allPriced ? sumCents(lines.map((line) => line.lineHigh), setup?.amount ?? 0) : null;

  const tax: OrderEstimate["tax"] =
    subtotalLow !== null && subtotalHigh !== null
      ? { status: "estimated", rate: SALES_TAX_RATE, low: cents(subtotalLow * SALES_TAX_RATE), high: cents(subtotalHigh * SALES_TAX_RATE) }
      : { status: "unknown", note: "worked out once every line has a price" };
  const delivery: OrderEstimate["delivery"] =
    state.fulfillment.value === "pickup" ? { status: "pickup" } : { status: "unknown", note: state.fulfillment.value === "shipping" ? "no shipping rule yet; staff add shipping" : "pickup or shipping not chosen yet" };

  // Why a person must still look, even when every line has a price.
  const missing = openQuestions(state);
  if (missing.length > 0) reviewReasons.push({ code: "missing-details", itemId: null, detail: `still unknown: ${[...new Set(missing.map((question) => question.field))].join(", ")}` });
  for (const conflict of findConflicts(state)) reviewReasons.push({ code: "conflicting-details", itemId: conflict.itemId, detail: conflict.detail });
  if (state.summaryConfirmedRevision !== state.revision) reviewReasons.push({ code: "summary-not-confirmed", itemId: null, detail: "the customer has not confirmed the itemised summary as it stands" });
  if (REVIEW_THRESHOLDS.maxAutoPieces !== null && pieces !== null && pieces > REVIEW_THRESHOLDS.maxAutoPieces) reviewReasons.push({ code: "over-piece-limit", itemId: null, detail: `${pieces} pieces is over the ${REVIEW_THRESHOLDS.maxAutoPieces} limit for automatic pricing` });
  const used = new Set<RuleGroup>(lines.flatMap((line) => line.rules));
  if (setup !== null) used.add("setupFee");
  if (tax.status === "estimated") used.add("salesTax");
  for (const group of used) if (!RULE_VERIFICATION[group].verified) reviewReasons.push({ code: "unverified-rule", itemId: null, detail: `${group}: ${RULE_VERIFICATION[group].note}` });
  if (!options.artworkReviewed) reviewReasons.push({ code: "artwork-not-reviewed", itemId: null, detail: "artwork has not been checked by staff" });
  if (!options.timingConfirmed) reviewReasons.push({ code: "timing-unconfirmed", itemId: null, detail: "the deadline has not been confirmed against the production calendar" });

  const kind: OrderEstimate["kind"] = !allPriced ? "needs-staff" : AUTO_FINAL_PRICING_ENABLED && reviewReasons.length === 0 ? "final" : "indicative";
  return {
    rulesVersion: ORDER_RULES_VERSION,
    computedAt: options.now,
    basedOnRevision: state.pricingRevision,
    kind,
    lines,
    unpriced,
    setup,
    subtotalLow,
    subtotalHigh,
    tax,
    delivery,
    assumptions,
    reviewReasons,
  };
}

function cents(dollars: number): number {
  return toCents(dollars) / 100;
}

function sumCents(amounts: number[], extra: number): number {
  return (amounts.reduce((sum, amount) => sum + toCents(amount), 0) + toCents(extra)) / 100;
}

// ---------------------------------------------------------------------------
// Comparisons
// ---------------------------------------------------------------------------

export interface Scenario {
  label: string;
  /** Changes to one item, for this comparison only. The order itself is not changed. */
  itemId: string;
  changes: Partial<{ method: DecorationMethod; supply: "customer" | "shop"; quantity: number }>;
}

/**
 * Prices the same order under other choices, side by side, without asking the customer to choose first.
 * Each scenario is labelled; one with no rule comes back as needs-staff rather than with a made-up price.
 */
export function compareScenarios(state: OrderState, scenarios: Scenario[], options: PriceOptions): Array<{ label: string; estimate: OrderEstimate }> {
  return scenarios.map((scenario) => {
    const items = state.items.map((item) => {
      if (item.id !== scenario.itemId) return item;
      const next = { ...item };
      const hypothetical = <T>(value: T) => ({ value, status: "proposed" as const, source: "assistant" as const, said: null, confidence: null });
      if (scenario.changes.method !== undefined) next.method = hypothetical(scenario.changes.method);
      if (scenario.changes.supply !== undefined) next.supply = hypothetical(scenario.changes.supply);
      if (scenario.changes.quantity !== undefined) next.quantity = hypothetical(scenario.changes.quantity);
      return next;
    });
    return { label: scenario.label, estimate: priceOrder({ ...state, items }, options) };
  });
}

