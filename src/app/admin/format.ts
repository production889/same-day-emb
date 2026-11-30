import type { QuoteRow, QuoteStatus } from "@/server/db";

export const STATUS_LABELS: Record<QuoteStatus, string> = {
  "awaiting-approval": "Awaiting approval",
  "in-progress": "Chat in progress",
  approved: "Approved, not paid",
  paid: "Paid",
  rejected: "Rejected",
};

export const STATUS_BADGE_CLASSES: Record<QuoteStatus, string> = {
  "awaiting-approval": "bg-notice/15 text-notice",
  "in-progress": "bg-raised text-slate",
  approved: "bg-notice/15 text-notice",
  paid: "bg-lime/15 text-lime",
  rejected: "bg-danger/15 text-danger",
};

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function money(value: number | null): string {
  return value === null ? "Not set" : dollars.format(value);
}

const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4 });

/** API costs are often a fraction of a cent, so amounts under a dollar show four decimals. */
export function apiCost(value: number): string {
  return value !== 0 && Math.abs(value) < 1 ? cents.format(value) : dollars.format(value);
}

/** "2026-11-24" to "Tue, Nov 24". Dates are calendar days, so format them in UTC. */
export function calendarDay(iso: string | null): string {
  if (iso === null) return "Not given";
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}

export function timestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Los_Angeles",
  }).format(date);
}

export function jobTitle(quote: QuoteRow): string {
  const parts = [quote.quantity, quote.garment_color, quote.product].filter((part) => part !== null && part !== "");
  return parts.length > 0 ? parts.join(" ") : "No job details yet";
}

export function decorationLine(quote: QuoteRow): string {
  const method =
    quote.decoration_method === "embroidery" ? "Embroidery" : quote.decoration_method === "dtf" ? "DTF print" : "Method not chosen";
  return quote.placement ? `${method}, ${quote.placement}` : method;
}
