import {
  BUSINESS_TIME_ZONE,
  DIGITIZING_FEE,
  DIGITIZING_WAIVED_AT_QUANTITY,
  ESTIMATE_RANGE_PERCENT,
  QUANTITY_TIERS,
  RATE_CARD,
  RUSH_SURCHARGES,
  type ProductCategory,
} from "@/config/pricing";
import type { DecorationMethod } from "@/domain/project";

/**
 * Deterministic price estimate. Pure code over the rate card in
 * src/config/pricing.ts: no model output ever reaches these numbers.
 * The result is a starting estimate for the customer and a draft for the
 * owner to approve, never a committed price.
 */

export interface EstimateInput {
  category: ProductCategory | null;
  decorationMethod: DecorationMethod | null;
  quantity: number | null;
  /** YYYY-MM-DD in-hands date, or null when unknown. */
  requestedDate: string | null;
}

export interface PriceEstimate {
  quantity: number;
  decorationMethod: DecorationMethod;
  suggestedStyle: string;
  perPieceLow: number;
  perPieceHigh: number;
  totalLow: number;
  totalHigh: number;
  /** One-time fee already included in the totals; 0 when waived or not embroidery. */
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

function tierIndex(quantity: number): number {
  let index = 0;
  QUANTITY_TIERS.forEach((minimum, position) => {
    if (quantity >= minimum) index = position;
  });
  return index;
}

export function estimateQuote(input: EstimateInput, todayIso: string = businessToday()): PriceEstimate | null {
  const { category, quantity, requestedDate } = input;
  if (category === null || category === "other") return null;
  if (quantity === null || !Number.isInteger(quantity) || quantity <= 0) return null;

  const rates = RATE_CARD[category];
  // Hats are embroidered unless the customer says otherwise.
  const method = input.decorationMethod ?? (category === "hats" ? "embroidery" : null);
  if (method === null) return null;

  const base = rates[method]?.[tierIndex(quantity)];
  if (base === undefined) return null;

  const daysOut = requestedDate === null ? null : daysBetween(todayIso, requestedDate);
  const rush =
    daysOut === null || daysOut < 0 ? undefined : RUSH_SURCHARGES.find((tier) => daysOut <= tier.maxDaysOut);
  const rushPercent = rush?.percent ?? 0;

  const perPieceLow = roundToQuarter(base * (1 + rushPercent / 100));
  const perPieceHigh = roundToQuarter(perPieceLow * (1 + ESTIMATE_RANGE_PERCENT / 100));
  const setupFee = method === "embroidery" && quantity < DIGITIZING_WAIVED_AT_QUANTITY ? DIGITIZING_FEE : 0;

  return {
    quantity,
    decorationMethod: method,
    suggestedStyle: rates.suggestedStyle,
    perPieceLow,
    perPieceHigh,
    totalLow: perPieceLow * quantity + setupFee,
    totalHigh: perPieceHigh * quantity + setupFee,
    setupFee,
    rushPercent,
    rushLabel: rush?.label ?? null,
  };
}
