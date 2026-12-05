/**
 * A quote's line items. Most quotes have one item and keep it in the quote's own columns (product,
 * quantity, final_per_piece). A quote with two or more items keeps them as lists instead: `line_items`
 * as requested and priced by the assistant, and `final_items` as the owner approved them.
 *
 * Money here is dollars with at most two decimals; totals are added up in whole cents.
 */

/** One requested line. `perPiece` is the assistant's price, waiting for the owner; null when unpriced. */
export interface QuoteLine {
  description: string;
  color: string | null;
  quantity: number;
  perPiece: number | null;
}

/** One line as the owner approved it. This is what the customer pays. */
export interface ApprovedLine {
  description: string;
  quantity: number;
  perPiece: number;
}

export const MAX_LINES = 20;

export const toCents = (dollars: number) => Math.round(dollars * 100);

export function lineName(line: { description: string; color?: string | null }): string {
  return [line.color, line.description].filter(Boolean).join(" ");
}

/** The short text and piece count stored on the quote itself, used in lists, emails and texts. */
export function summarize(lines: QuoteLine[]): { product: string; quantity: number } {
  const names = lines.map(lineName);
  const product = names.length <= 2 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
  return { product: product.slice(0, 120), quantity: lines.reduce((sum, line) => sum + line.quantity, 0) };
}

/** Lines plus setup and other charges, in cents. Null while any line has no price. */
export function totalCents(lines: Array<{ quantity: number; perPiece: number | null }>, setupFee: number, otherCharges: number): number | null {
  let sum = toCents(setupFee) + toCents(otherCharges);
  for (const line of lines) {
    if (line.perPiece === null) return null;
    sum += toCents(line.perPiece) * line.quantity;
  }
  return sum;
}

interface Approved {
  product: string | null;
  garment_color: string | null;
  quantity: number | null;
  final_per_piece: number | null;
  final_items: ApprovedLine[] | null;
}

/** The approved lines of any quote, one item or many. Empty when nothing is approved. */
export function approvedLines(quote: Approved): ApprovedLine[] {
  if (quote.final_items !== null && quote.final_items.length > 0) return quote.final_items;
  if (quote.final_per_piece !== null && quote.quantity !== null && quote.quantity > 0) {
    return [{ description: lineName({ description: quote.product ?? "", color: quote.garment_color }) || "items", quantity: quote.quantity, perPiece: quote.final_per_piece }];
  }
  return [];
}
