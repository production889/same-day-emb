import {
  BUSINESS_TIME_ZONE,
  ESTIMATE_RANGE_PERCENT,
  OWN_ITEM_PRICES,
  OWN_ITEM_RUSH_DAYS,
  QUANTITY_TIERS,
  RATE_CARD,
  RUSH_SURCHARGES,
  SETUP_FEE,
  type ProductCategory,
} from "@/config/pricing";
import { customerItemPriceEach, garmentPriceEach, type SheetSpot } from "@/domain/embroidery-sheets";
import type { DecorationMethod } from "@/domain/project";

/**
 * Deterministic price estimate. Pure code over the rate card in
 * src/config/pricing.ts: no model output ever reaches these numbers.
 * The result is a starting estimate for the customer and a draft for the
 * owner to approve, never a committed price.
 */

/** What kind of item the customer is bringing. "other" has no price rule. */
export const OWN_ITEM_KINDS = ["sash", "shirt", "sweatshirt", "other"] as const;
export type OwnItemKind = (typeof OWN_ITEM_KINDS)[number];

/** Where the design goes, as far as pricing cares. */
export const DESIGN_SPOTS = ["left-chest", "large-back", "other-single", "multiple"] as const;
export type DesignSpot = (typeof DESIGN_SPOTS)[number];

export interface EstimateInput {
  category: ProductCategory | null;
  decorationMethod: DecorationMethod | null;
  quantity: number | null;
  /** YYYY-MM-DD in-hands date, or null when unknown. */
  requestedDate: string | null;
  /** The customer brings the items, so the price is for the decoration only. */
  ownItems?: boolean;
  ownItemKind?: OwnItemKind | null;
  designSpot?: DesignSpot | null;
  /** The order is for a company, which sees the setup fee as its own line. */
  forCompany?: boolean | null;
  /** Mixed products and other jobs no rule covers. They get no automatic price. */
  needsPersonPrice?: boolean;
}

export interface PriceEstimate {
  quantity: number;
  decorationMethod: DecorationMethod;
  /** The garment the price includes, or null when the customer brings their own. */
  suggestedStyle: string | null;
  perPieceLow: number;
  perPieceHigh: number;
  totalLow: number;
  totalHigh: number;
  /** One-time setup shown as its own line and included in the totals; 0 when there is none or it is inside the price each. */
  setupFee: number;
  rushPercent: number;
  rushLabel: string | null;
}

/** Today's date (YYYY-MM-DD) in the business time zone. */
export function businessToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function daysBetween(fromIso: string, toIso: string): number | null {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return Math.round((to - from) / 86_400_000);
}

function roundToQuarter(value: number): number {
  return Math.round(value * 4) / 4;
}

/** Rounds up, so a setup fee spread over the pieces is never short. */
function upToQuarter(value: number): number {
  return Math.ceil(Math.round(value * 400) / 100) / 4;
}

export function tierIndex(quantity: number): number {
  let index = 0;
  QUANTITY_TIERS.forEach((minimum, position) => {
    if (quantity >= minimum) index = position;
  });
  return index;
}

export function estimateQuote(input: EstimateInput, todayIso: string = businessToday()): PriceEstimate | null {
  const { quantity, requestedDate } = input;
  if (input.needsPersonPrice) return null;
  if (quantity === null || !Number.isInteger(quantity) || quantity <= 0) return null;
  const daysOut = requestedDate === null ? null : daysBetween(todayIso, requestedDate);
  return input.ownItems ? ownItemEstimate(input, quantity, daysOut) : garmentEstimate(input, quantity, daysOut);
}

function ownItemEstimate(input: EstimateInput, quantity: number, daysOut: number | null): PriceEstimate | null {
  const { ownItemKind: kind, designSpot: spot } = input;
  if (input.decorationMethod === "dtf") return null;
  if (daysOut !== null && daysOut <= OWN_ITEM_RUSH_DAYS) return null;

  if (kind === "sash") {
    const each = OWN_ITEM_PRICES.sash;
    return {
      quantity,
      decorationMethod: "embroidery",
      suggestedStyle: null,
      perPieceLow: each,
      perPieceHigh: each,
      totalLow: each * quantity,
      totalHigh: each * quantity,
      setupFee: 0,
      rushPercent: 0,
      rushLabel: null,
    };
  }
  if (input.decorationMethod !== "embroidery") return null;

  let base: number | null = null;
  if (kind === "shirt" && spot === "left-chest") base = OWN_ITEM_PRICES.shirtLeftChest;
  if ((kind === "shirt" || kind === "sweatshirt") && spot === "large-back") base = OWN_ITEM_PRICES.largeBack;
  // Anything else they bring is priced from the owner's costs, once those are filled in.
  if (base === null && kind !== null && kind !== undefined && spot !== null && spot !== undefined && spot !== "multiple") {
    base = customerItemPriceEach(spot);
  }
  return base === null ? null : withSetup(base, quantity, "embroidery", input.forCompany === true, null, undefined);
}

function garmentEstimate(input: EstimateInput, quantity: number, daysOut: number | null): PriceEstimate | null {
  const { category } = input;
  if (category === null || category === "other") return null;
  // The rate card covers one ordinary spot. A second spot or a large back design has no price rule yet.
  if (input.designSpot === "multiple" || input.designSpot === "large-back") return null;

  const rates = RATE_CARD[category];
  // Hats are embroidered unless the customer says otherwise.
  const method = input.decorationMethod ?? (category === "hats" ? "embroidery" : null);
  if (method === null) return null;

  // Embroidery is priced from the owner's costs once they are filled in; until then, from the rate card.
  const fromCosts = method === "embroidery" ? garmentPriceEach(category, sheetSpot(category, input.designSpot ?? null), quantity) : null;
  const base = fromCosts ?? rates[method]?.[tierIndex(quantity)];
  if (base === undefined) return null;

  const rush = daysOut === null || daysOut < 0 ? undefined : RUSH_SURCHARGES.find((tier) => daysOut <= tier.maxDaysOut);
  return withSetup(base, quantity, method, input.forCompany === true, rates.suggestedStyle, rush);
}

/** The cost-sheet spot for one ordinary design on a garment we supply. */
function sheetSpot(category: Exclude<ProductCategory, "other">, spot: DesignSpot | null): SheetSpot {
  if (category === "hats") return "hat-front";
  return spot === "other-single" ? "other-single" : "left-chest";
}

/** Adds rush and setup: setup as its own line for a company, inside the price each for anyone else. */
function withSetup(
  base: number,
  quantity: number,
  method: DecorationMethod,
  forCompany: boolean,
  suggestedStyle: string | null,
  rush: { percent: number; label: string } | undefined,
): PriceEstimate {
  const rushPercent = rush?.percent ?? 0;
  const setup = method === "embroidery" ? SETUP_FEE : 0;
  const setupFee = forCompany ? setup : 0;
  const decorated = roundToQuarter(base * (1 + rushPercent / 100));
  const perPieceLow = forCompany ? decorated : upToQuarter(decorated + setup / quantity);
  const perPieceHigh = roundToQuarter(perPieceLow * (1 + ESTIMATE_RANGE_PERCENT / 100));
  return {
    quantity,
    decorationMethod: method,
    suggestedStyle,
    perPieceLow,
    perPieceHigh,
    totalLow: perPieceLow * quantity + setupFee,
    totalHigh: perPieceHigh * quantity + setupFee,
    setupFee,
    rushPercent,
    rushLabel: rush?.label ?? null,
  };
}

/** How every price text begins, so the site can tell whether a customer has been texted one. */
export const PRICE_TEXT_START = "Starting price:";

function dollars(value: number): string {
  return `$${Number.isInteger(value) ? value.toLocaleString("en-US") : value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function range(low: number, high: number): string {
  return low === high ? dollars(low) : `about ${dollars(low)} to ${dollars(high)}`;
}

/** The starting price as a text message. Written by code from the estimate, never by the model. */
export function priceText(estimate: PriceEstimate): string {
  const { quantity } = estimate;
  const totalLow = Math.round(estimate.totalLow);
  const totalHigh = Math.round(estimate.totalHigh);
  const each = range(estimate.perPieceLow, estimate.perPieceHigh);
  const total = range(totalLow, totalHigh);
  const price =
    estimate.setupFee > 0
      ? `${each} each plus a one-time ${dollars(estimate.setupFee)} setup, so ${total} for ${quantity}`
      : quantity === 1
        ? `${total} for 1`
        : `${each} each, so ${total} for ${quantity}`;
  const garment = estimate.suggestedStyle === null ? "" : `, using the ${estimate.suggestedStyle}`;
  const rush = estimate.rushPercent > 0 ? ", rush included" : "";
  return `${PRICE_TEXT_START} ${price}${garment}${rush}, before tax and any shipping. Our team confirms the final price.`;
}

/**
 * The price to add under the AI's next text, or null for none: once where the design goes is known, again
 * when the price changes, and again when the customer asks about price.
 */
export function priceTextToSend(
  estimate: PriceEstimate | null,
  designSpot: DesignSpot | null,
  history: ReadonlyArray<{ role: "user" | "assistant"; content: string }>,
): string | null {
  if (estimate === null || (designSpot === null && estimate.suggestedStyle !== null)) return null;
  const text = priceText(estimate);
  const lastPrice = history.findLast((turn) => turn.role === "assistant" && turn.content.includes(PRICE_TEXT_START));
  const unanswered = history.slice(history.findLastIndex((turn) => turn.role === "assistant") + 1);
  const asked = unanswered.some((turn) => /how much|pric|cost|quote|estimate|\btotal\b/i.test(turn.content));
  return asked || lastPrice === undefined || !lastPrice.content.includes(text) ? text : null;
}
