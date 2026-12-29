import {
  BUSINESS_SHEET,
  BUSINESS_TIME_ZONE,
  ESTIMATE_RANGE_PERCENT,
  GARMENT_COSTS,
  GARMENT_MARKUP_PERCENT,
  GIFT_SHEET,
  OWN_ITEM_PRICES,
  JACKET_BACK_SHEET,
  OWN_ITEM_RUSH,
  QUANTITY_TIERS,
  RATE_CARD,
  RUSH_SURCHARGES,
  SETUP_FEE,
  STOLE_RUSH_BUSINESS_DAYS,
  STOLE_SHEET,
  SUPPLIED_EMBROIDERY_SHEET,
  type ProductCategory,
  type StolePlacementKind,
} from "@/config/pricing";
import type { DecorationMethod } from "@/domain/project";

/**
 * Deterministic price estimate. Pure code over the rate card in
 * src/config/pricing.ts: no model output ever reaches these numbers.
 * The result is a starting estimate for the customer and a draft for the
 * owner to approve, never a committed price.
 */

/**
 * What kind of item the customer is bringing. "other" has no price rule. "stole" was split from "sash"
 * (2026-12-29) for the stole sheet; a sash, and any saved order marked "sash", keeps the sash price.
 */
export const OWN_ITEM_KINDS = ["sash", "stole", "shirt", "sweatshirt", "jacket", "other"] as const;
export type OwnItemKind = (typeof OWN_ITEM_KINDS)[number];

/** Where the design goes, as far as pricing cares. */
export const DESIGN_SPOTS = ["left-chest", "large-back", "other-single", "multiple"] as const;
export type DesignSpot = (typeof DESIGN_SPOTS)[number];

/** text: names, words or numbers typed on a computer, no setup. logo: artwork that needs a setup. */
export const DESIGN_KINDS = ["text", "logo"] as const;
export type DesignKind = (typeof DESIGN_KINDS)[number];

/** How many of each placement go on one stole, as the stole sheet prices them. */
export type StolePlacements = Record<StolePlacementKind, number>;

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
  /** Text or a logo. Unknown is priced as a logo, so the starting price is never short. */
  designKind?: DesignKind | null;
  /** A stole: what goes on each one. Null when the customer has not said, which gets no price. */
  stolePlacements?: StolePlacements | null;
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
  /** Gift sheet only: the first piece costs more than the rest. Null when every piece costs the same. */
  firstPiece: number | null;
  eachAfter: number | null;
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
  if (!input.ownItems) return garmentEstimate(input, quantity, daysOut);
  const businessDays = requestedDate === null ? null : businessDaysBetween(todayIso, requestedDate);
  if (input.ownItemKind === "stole") return stoleEstimate(input, quantity, businessDays);
  return ownItemEstimate(input, quantity, ownItemRushPercent(businessDays));
}

/** Price of one stole: the sum of its placements on the stole sheet. Null when nothing is known to go on it. */
export function stoleEach(placements: StolePlacements | null | undefined): number | null {
  if (placements === null || placements === undefined) return null;
  const counts = Object.values(placements);
  if (counts.some((count) => !Number.isInteger(count) || count < 0) || counts.every((count) => count === 0)) return null;
  return (Object.keys(STOLE_SHEET) as StolePlacementKind[]).reduce((sum, kind) => sum + STOLE_SHEET[kind].each * placements[kind], 0);
}

/**
 * Stoles the customer brings, from the stole sheet: no setup, no quantity tiers. The sheet's rush options are
 * unclear (whether the $50 fee is per stole or per order), so a stole needed within the rush window gets no
 * automatic price and the owner prices it.
 */
function stoleEstimate(input: EstimateInput, quantity: number, businessDays: number | null): PriceEstimate | null {
  if (input.decorationMethod === "dtf") return null;
  if (businessDays !== null && businessDays <= STOLE_RUSH_BUSINESS_DAYS) return null;
  const each = stoleEach(input.stolePlacements);
  return each === null ? null : exactEstimate(quantity, each, each * quantity, 0, null, 0);
}

/** Monday-to-Friday days after `fromIso` up to and including `toIso`: 0 for today, null for a past or bad date. */
export function businessDaysBetween(fromIso: string, toIso: string): number | null {
  const days = daysBetween(fromIso, toIso);
  if (days === null || days < 0) return null;
  const start = Date.parse(`${fromIso}T00:00:00Z`);
  let count = 0;
  for (let offset = 1; offset <= days; offset += 1) {
    const weekday = new Date(start + offset * 86_400_000).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

/** The hidden rush on customers' own items. */
export function ownItemRushPercent(businessDays: number | null): number {
  if (businessDays === null) return 0;
  return OWN_ITEM_RUSH.find((step) => businessDays <= step.maxBusinessDays)?.percent ?? 0;
}

function stepPrice(sheet: ReadonlyArray<{ minQuantity: number; each: number }>, quantity: number): number {
  let each = sheet[0]?.each ?? 0;
  for (const step of sheet) if (quantity >= step.minQuantity) each = step.each;
  return each;
}

function ownItemEstimate(input: EstimateInput, quantity: number, rushPercent: number): PriceEstimate | null {
  const { ownItemKind: kind, designSpot: spot } = input;
  if (input.decorationMethod === "dtf") return null;
  const rushed = (price: number) => roundToQuarter(price * (1 + rushPercent / 100));

  if (kind === "sash") {
    const each = rushed(OWN_ITEM_PRICES.sash);
    return exactEstimate(quantity, each, each * quantity, 0, null, rushPercent);
  }
  if (input.decorationMethod !== "embroidery") return null;
  if (kind === null || kind === undefined || spot === null || spot === undefined || spot === "multiple") return null;

  const forCompany = input.forCompany === true;
  const setup = input.designKind === "text" ? 0 : SETUP_FEE;
  if (spot === "large-back") {
    const each =
      kind === "jacket" ? stepPrice(JACKET_BACK_SHEET, quantity) : kind === "shirt" || kind === "sweatshirt" ? OWN_ITEM_PRICES.largeBack : null;
    return each === null ? null : perPieceEstimate(quantity, rushed(each), setup, forCompany, rushPercent);
  }
  return sheetEstimate(quantity, forCompany, setup, rushed, rushPercent);
}

/** Price each for a garment we supply with one logo: cost plus markup, plus the flat amount for the quantity. */
export function suppliedEach(category: Exclude<ProductCategory, "other">, quantity: number): number | null {
  const cost = GARMENT_COSTS[category];
  if (cost === undefined) return null;
  return upToHalf(cost * (1 + GARMENT_MARKUP_PERCENT / 100) + stepPrice(SUPPLIED_EMBROIDERY_SHEET, quantity));
}

/** Embroidery per piece on the small-business sheet. */
export function businessEach(quantity: number): number {
  return stepPrice(BUSINESS_SHEET, quantity);
}

/** A price each plus setup: setup as its own line for a company, inside the price each for anyone else. */
function perPieceEstimate(quantity: number, each: number, setup: number, forCompany: boolean, rushPercent: number): PriceEstimate {
  if (forCompany) return exactEstimate(quantity, each, each * quantity + setup, setup, null, rushPercent);
  const perPiece = upToQuarter(each + setup / quantity);
  return exactEstimate(quantity, perPiece, perPiece * quantity, 0, null, rushPercent);
}

/**
 * One small design on items the customer brings. A company gets the business sheet with setup as its own
 * line. Anyone else gets the gift sheet, or the business sheet with the setup inside the price when that
 * comes to less, so a gift never costs more than the same job for a business.
 */
function sheetEstimate(
  quantity: number,
  forCompany: boolean,
  setup: number,
  rushed: (price: number) => number,
  rushPercent: number,
): PriceEstimate {
  const each = rushed(businessEach(quantity));
  if (forCompany) return perPieceEstimate(quantity, each, setup, true, rushPercent);

  const sheet = setup > 0 ? GIFT_SHEET.logo : GIFT_SHEET.text;
  const gift = { first: rushed(sheet.first), eachAfter: rushed(sheet.eachAfter) };
  const giftTotal = gift.first + gift.eachAfter * (quantity - 1);
  if (giftTotal <= each * quantity + setup) {
    const split = quantity > 1 && gift.first !== gift.eachAfter ? gift : null;
    return exactEstimate(quantity, quantity === 1 ? gift.first : upToQuarter(giftTotal / quantity), giftTotal, 0, split, rushPercent);
  }
  return perPieceEstimate(quantity, each, setup, false, rushPercent);
}

/** A sheet price: one number, not a range. */
function exactEstimate(
  quantity: number,
  perPiece: number,
  total: number,
  setupFee: number,
  split: { first: number; eachAfter: number } | null,
  rushPercent: number,
): PriceEstimate {
  return {
    quantity,
    decorationMethod: "embroidery",
    suggestedStyle: null,
    perPieceLow: perPiece,
    perPieceHigh: perPiece,
    totalLow: total,
    totalHigh: total,
    setupFee,
    firstPiece: split?.first ?? null,
    eachAfter: split?.eachAfter ?? null,
    rushPercent,
    rushLabel: null,
  };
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

  const base = method === "embroidery" ? (suppliedEach(category, quantity) ?? rates.embroidery?.[tierIndex(quantity)]) : rates[method]?.[tierIndex(quantity)];
  if (base === undefined || base === null) return null;

  const rush = daysOut === null || daysOut < 0 ? undefined : RUSH_SURCHARGES.find((tier) => daysOut <= tier.maxDaysOut);
  const forCompany = input.forCompany === true;
  const logo = input.designKind !== "text";
  const business = withSetup(base, quantity, method, forCompany, logo, rates.suggestedStyle, rush);
  if (forCompany || method !== "embroidery") return business;
  const gift = suppliedGiftEstimate(category, quantity, logo, rates.suggestedStyle, rush);
  return gift !== null && gift.totalLow <= business.totalLow ? gift : business;
}

/**
 * A personal order on a garment we supply: the garment at cost plus markup, plus the gift sheet, so one gift
 * with a logo never shows a separate setup. Null when the style has no stored cost.
 */
function suppliedGiftEstimate(
  category: Exclude<ProductCategory, "other">,
  quantity: number,
  logo: boolean,
  suggestedStyle: string,
  rush: { percent: number; label: string } | undefined,
): PriceEstimate | null {
  const cost = GARMENT_COSTS[category];
  if (cost === undefined) return null;
  const sheet = logo ? GIFT_SHEET.logo : GIFT_SHEET.text;
  const rushed = (price: number) => upToHalf(price * (1 + (rush?.percent ?? 0) / 100));
  const garment = cost * (1 + GARMENT_MARKUP_PERCENT / 100);
  const first = rushed(garment + sheet.first);
  const eachAfter = rushed(garment + sheet.eachAfter);
  const total = first + eachAfter * (quantity - 1);
  return {
    quantity,
    decorationMethod: "embroidery",
    suggestedStyle,
    perPieceLow: quantity === 1 ? first : upToQuarter(total / quantity),
    perPieceHigh: quantity === 1 ? first : upToQuarter(total / quantity),
    totalLow: total,
    totalHigh: total,
    setupFee: 0,
    firstPiece: quantity > 1 ? first : null,
    eachAfter: quantity > 1 ? eachAfter : null,
    rushPercent: rush?.percent ?? 0,
    rushLabel: rush?.label ?? null,
  };
}

function upToHalf(value: number): number {
  return Math.ceil(value * 2 - 1e-9) / 2;
}

/** Adds rush and, for a logo, setup: as its own line for a company, inside the price each for anyone else. */
function withSetup(
  base: number,
  quantity: number,
  method: DecorationMethod,
  forCompany: boolean,
  logo: boolean,
  suggestedStyle: string | null,
  rush: { percent: number; label: string } | undefined,
): PriceEstimate {
  const rushPercent = rush?.percent ?? 0;
  const setup = method === "embroidery" && logo ? SETUP_FEE : 0;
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
    firstPiece: null,
    eachAfter: null,
    rushPercent,
    rushLabel: rush?.label ?? null,
  };
}

/** The estimate as the customer's browser gets it: a hidden rush is left out. */
export function customerEstimate(estimate: PriceEstimate | null): PriceEstimate | null {
  if (estimate === null || estimate.rushLabel !== null) return estimate;
  return { ...estimate, rushPercent: 0 };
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
  const setup = `a one-time ${dollars(estimate.setupFee)} logo setup (none on reorders)`;
  const price =
    estimate.setupFee > 0
      ? quantity === 1
        ? `${each} plus ${setup}, so ${total} for 1`
        : `${each} each plus ${setup}, so ${total} for ${quantity}`
      : estimate.firstPiece !== null && estimate.eachAfter !== null
        ? `${dollars(estimate.firstPiece)} for the first and ${dollars(estimate.eachAfter)} for each one after, so ${total} for ${quantity}`
        : quantity === 1
        ? `${total} for 1`
        : `${each} each, so ${total} for ${quantity}`;
  const garment = estimate.suggestedStyle === null ? "" : `, using the ${estimate.suggestedStyle}`;
  // Rush on customers' own items has no label: it is built into the price and never named.
  const rush = estimate.rushLabel !== null ? ", rush included" : "";
  return `${PRICE_TEXT_START} ${price}${garment}${rush}, before tax and any shipping.`;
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
