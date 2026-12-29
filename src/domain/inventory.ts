/**
 * In-house inventory: garments and other blanks the shop has on its own shelves, counted by hand. This is
 * not supplier stock: what S&S has in its warehouses is on the Blanks page and is never stored here.
 *
 * The fields follow the paper Inventory Count Sheet: category, item / product (a style number or a plain
 * description), brand, color, size, qty, condition, location (a box), use for, and notes / needs review.
 * One row is one style, color and size in one place. The same item can be in two boxes as two rows.
 */

/**
 * "unknown" is for a sheet row whose condition was left blank or can't be read. It is never counted as new:
 * such a row goes to Needs review until someone looks at the garment.
 */
export const CONDITIONS = ["new", "washed", "damaged", "unknown"] as const;
export type Condition = (typeof CONDITIONS)[number];
export const CONDITION_LABELS: Record<Condition, string> = { new: "New", washed: "Washed", damaged: "Damaged", unknown: "Not recorded" };

/** Why a count changed. Shown in an item's history. */
export const CHANGE_KINDS = ["added", "recounted", "used", "received", "edited", "removed", "restored"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export const CHANGE_LABELS: Record<ChangeKind, string> = {
  added: "Added",
  recounted: "Recounted",
  used: "Used on a job",
  received: "Received",
  edited: "Details changed",
  removed: "Removed",
  restored: "Put back",
};
/** The reasons staff can pick when they change a count by hand. */
export const COUNT_REASONS = ["recounted", "used", "received"] as const satisfies readonly ChangeKind[];
export type CountReason = (typeof COUNT_REASONS)[number];

export const MAX_QTY = 100_000;
export const LIMITS = { category: 40, style: 60, brand: 60, color: 40, size: 20, location: 40, useFor: 80, notes: 300, countedBy: 60 } as const;

/** Categories written on the count sheets so far, offered as suggestions. Anything else can be typed. */
export const SUGGESTED_CATEGORIES = [
  "Shirt",
  "Poly shirt",
  "Long sleeve",
  "Poly long sleeve",
  "Polo",
  "Long sleeve polo",
  "Tank",
  "Hoodie",
  "Sweatshirt",
  "Jacket",
  "Varsity jacket",
  "Vest",
  "Safety vest",
  "Button up",
  "Jersey",
  "Thermal",
  "Tunic",
  "Scrub",
  "Shorts",
  "Apron",
  "Onesie",
  "Tote",
] as const;

const squeeze = (value: string): string => value.replace(/\s+/g, " ").trim();
const capitalize = (value: string): string => (value.charAt(0).toUpperCase() + value.slice(1));

/** "LONGSLEEVE" or "poly  shirt" become "Long sleeve" and "Poly shirt": first letter capital, the rest lower case. */
export function normalizeCategory(typed: string): string {
  const lower = squeeze(typed).toLowerCase().replace(/\blongsleeve\b/g, "long sleeve").replace(/\bbutton-up\b/g, "button up");
  return capitalize(lower).slice(0, LIMITS.category);
}

/** Brand spellings that mean the same brand. The key is the typed brand in lower case, without spaces or punctuation. */
const BRAND_ALIASES: Record<string, string> = {
  portco: "Port & Company",
  portandco: "Port & Company",
  portcompany: "Port & Company",
  portandcompany: "Port & Company",
  portauth: "Port Authority",
  portauthority: "Port Authority",
  sporttek: "Sport-Tek",
  sporttex: "Sport-Tek",
  nextlevel: "Next Level",
  bellacanvas: "Bella + Canvas",
  bellacanvass: "Bella + Canvas",
  americanapparel: "American Apparel",
  laapparel: "Los Angeles Apparel",
  losangelesapparel: "Los Angeles Apparel",
  comfortcolors: "Comfort Colors",
  cottonheritage: "Cotton Heritage",
  independenttradingco: "Independent Trading Co.",
  laneseven: "Lane Seven",
  shaka: "Shaka Wear",
  shakawear: "Shaka Wear",
  proclub: "Pro Club",
  ogio: "OGIO",
};
/** What staff write when a garment has no brand label. */
const NO_BRAND = new Set(["notag", "none", "nobrand", "unknown", "na"]);

const brandKey = (typed: string): string => typed.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The brand as the shop spells it, or null when there is none ("No tag", "None"). Unknown brands are kept as typed. */
export function normalizeBrand(typed: string): string | null {
  const brand = squeeze(typed);
  const key = brandKey(brand);
  if (key === "" || NO_BRAND.has(key)) return null;
  return (BRAND_ALIASES[key] ?? brand).slice(0, LIMITS.brand);
}

/**
 * A style number ("ST35Ø", "k110") in upper case with the slashed zero read as 0. A description such as
 * "heavy blend" or "core cotton" is kept as typed. Null when empty.
 */
export function normalizeStyle(typed: string): string | null {
  const style = squeeze(typed).replace(/[ØøΦ]/g, "0");
  if (style === "") return null;
  return (looksLikeCode(style) ? style.toUpperCase() : style).slice(0, LIMITS.style);
}

/** Letters and digits with no plain word in it: "ST350LS", "LS19001/PI7766", "CP-BUCK2-MN", not "6.5 ounce". */
function looksLikeCode(style: string): boolean {
  if (!/\d/.test(style) || !/[a-z]/i.test(style)) return false;
  return style.split(" ").every((word) => /\d/.test(word) || word.replace(/[^a-z]/gi, "").length <= 2);
}

/** True when the item / product field holds a style number, not only a description. */
export const hasStyleNumber = (style: string | null): boolean => style !== null && looksLikeCode(style);

const COLOR_ALIASES: Record<string, string> = { blk: "black", wht: "white", gry: "gray", grey: "gray", nvy: "navy", spec: "speckle" };

/** "BLK" becomes "Black", "light  gray" becomes "Light gray". */
export function normalizeColor(typed: string): string {
  const words = squeeze(typed).toLowerCase().split(" ").filter(Boolean).map((word) => COLOR_ALIASES[word] ?? word);
  return capitalize(words.join(" ")).slice(0, LIMITS.color);
}

const ADULT = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "6XL", "7XL"];
const SIZE_WORDS: Record<string, string> = { "x-small": "XS", small: "S", medium: "M", med: "M", large: "L", "x-large": "XL", xxl: "2XL", xxxl: "3XL", xxxxl: "4XL" };
export const ONE_SIZE = "One size";
/** What a sheet writes when a garment has no size. Kept as written: it is not the same as One size. */
export const NO_SIZE = "No size";
export const SIZE_NOT_APPLICABLE = "N/A";

function adultSize(typed: string): string | null {
  const word = typed.toLowerCase().replace(/\s+/g, "");
  const named = SIZE_WORDS[word];
  if (named) return named;
  const upper = word.toUpperCase();
  if (ADULT.includes(upper)) return upper;
  const xs = /^(\d)XL?$/.exec(upper);
  if (xs) return `${xs[1]}XL`;
  const range = /^(\d)XL?-(\d)XL?$/.exec(upper);
  if (range) return `${range[1]}XL-${range[2]}XL`;
  return null;
}

/**
 * Sizes written the shop's way: "xxl" → "2XL", "youth s" → "Youth S", "ladies m" → "Women's M",
 * "18m" → "18M", "OS" → "One size". "N/A" and "No size" are kept as written, not turned into One size.
 * Anything else is kept as typed, in capitals.
 */
export function normalizeSize(typed: string): string {
  const size = squeeze(typed);
  const lower = size.toLowerCase();
  if (lower === "") return "";
  if (["one size", "onesize", "os", "osfa"].includes(lower)) return ONE_SIZE;
  if (["n/a", "na"].includes(lower)) return SIZE_NOT_APPLICABLE;
  if (["no size", "nosize"].includes(lower)) return NO_SIZE;
  const baby = /^(\d{1,2}(?:\s*[-/]\s*\d{1,2})?)\s*m(?:o|onths?)?$/.exec(lower);
  if (baby?.[1]) return `${baby[1].replace(/\s+/g, "")}M`;
  const group = /^(youth|yth|y|women'?s?|womens|ladies|lady)\s+(.+)$/.exec(lower);
  if (group?.[1] && group[2]) {
    const inner = adultSize(group[2]);
    if (inner !== null) return `${group[1].startsWith("y") ? "Youth" : "Women's"} ${inner}`;
  }
  return (adultSize(size) ?? size.toUpperCase()).slice(0, LIMITS.size);
}

/** Sort key for sizes: sizeless, babies, youth, adult, women's, then anything else, each in size order. */
export function sizeRank(size: string): number {
  if (size === ONE_SIZE) return 0;
  if (size === SIZE_NOT_APPLICABLE) return 1;
  if (size === NO_SIZE) return 2;
  const baby = /^(\d{1,2})/.exec(size);
  if (baby && size.endsWith("M")) return 100 + Number(baby[1]);
  const [group, rest] = size.startsWith("Youth ") ? [200, size.slice(6)] : size.startsWith("Women's ") ? [400, size.slice(8)] : [300, size];
  const index = ADULT.indexOf(rest);
  return index === -1 ? 900 : group + index;
}

/**
 * A location as written on the sheet. "box #21", "BOX 21" and "#21" become "Box 21", so the same box is
 * always spelled the same. Anything else ("Display", "Shelf A") is kept as typed. Null when empty.
 */
export function normalizeLocation(typed: string): string | null {
  const location = squeeze(typed);
  if (location === "") return null;
  const box = /^(?:box\s*)?#?\s*(\d{1,4})$/i.exec(location);
  if (box) return `Box ${Number(box[1])}`;
  return capitalize(location).slice(0, LIMITS.location);
}

/** Boxes in number order, then other places by name, then items with no place at the end. */
export function compareLocations(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const boxA = /^Box (\d+)$/.exec(a);
  const boxB = /^Box (\d+)$/.exec(b);
  if (boxA && boxB) return Number(boxA[1]) - Number(boxB[1]);
  if (boxA) return -1;
  if (boxB) return 1;
  return a.localeCompare(b);
}

/** A count typed by staff: a whole number from 0 up. Null when it isn't one. */
export function parseQty(typed: string): number | null {
  const value = typed.trim();
  if (!/^\d{1,6}$/.test(value)) return null;
  const qty = Number(value);
  return qty <= MAX_QTY ? qty : null;
}

export interface InventoryInput {
  category: string;
  style: string;
  brand: string;
  color: string;
  size: string;
  qty: string;
  condition: string;
  location: string;
  useFor: string;
  notes: string;
  flagged: boolean;
}

export interface InventoryFields {
  category: string;
  style: string | null;
  brand: string | null;
  color: string;
  size: string;
  qty: number;
  condition: Condition;
  location: string | null;
  useFor: string | null;
  notes: string | null;
  /** Staff marked it for review by hand: damaged, customer-owned, unsure what it is. */
  flagged: boolean;
}

export type InventoryProblem = "category" | "color" | "size" | "qty" | "condition";

/** Checks and tidies what staff typed for one row. */
export function readInventoryInput(input: InventoryInput): { fields: InventoryFields } | { problem: InventoryProblem } {
  const category = normalizeCategory(input.category);
  if (category === "") return { problem: "category" };
  const color = normalizeColor(input.color);
  if (color === "") return { problem: "color" };
  const size = normalizeSize(input.size);
  if (size === "") return { problem: "size" };
  const qty = parseQty(input.qty);
  if (qty === null) return { problem: "qty" };
  const condition = CONDITIONS.find((value) => value === input.condition);
  if (condition === undefined) return { problem: "condition" };
  const optional = (value: string, max: number) => (squeeze(value) === "" ? null : squeeze(value).slice(0, max));
  return {
    fields: {
      category,
      style: normalizeStyle(input.style),
      brand: normalizeBrand(input.brand),
      color,
      size,
      qty,
      condition,
      location: normalizeLocation(input.location),
      useFor: optional(input.useFor, LIMITS.useFor),
      notes: optional(input.notes, LIMITS.notes),
      flagged: input.flagged,
    },
  };
}

export type ReviewReason = "flagged" | "damaged" | "no-condition" | "no-style" | "no-brand" | "no-location";
export const REVIEW_LABELS: Record<ReviewReason, string> = {
  flagged: "Marked for review",
  damaged: "Damaged",
  "no-condition": "Condition not recorded",
  "no-style": "No style number",
  "no-brand": "No brand / no tag",
  "no-location": "No box",
};

/**
 * What the sheet would send to Needs Review: marked by hand, damaged, condition not recorded, or missing
 * information. A plain
 * description ("heavy blend") with no style number counts as missing one, as the sheets note it.
 */
export function reviewReasons(item: Pick<InventoryFields, "style" | "brand" | "condition" | "location" | "flagged">): ReviewReason[] {
  const reasons: ReviewReason[] = [];
  if (item.flagged) reasons.push("flagged");
  if (item.condition === "damaged") reasons.push("damaged");
  if (item.condition === "unknown") reasons.push("no-condition");
  if (!hasStyleNumber(item.style)) reasons.push("no-style");
  if (item.brand === null) reasons.push("no-brand");
  if (item.location === null) reasons.push("no-location");
  return reasons;
}

/** A change to a count, for the history: how many before and after. Null when nothing changed. */
export function countChange(before: number, after: number): { delta: number } | null {
  return before === after ? null : { delta: after - before };
}

/** "Sport-Tek ST350 Black L": how an item is named in one line. */
export function itemLabel(item: Pick<InventoryFields, "category" | "style" | "brand" | "color" | "size">): string {
  return [item.brand, item.style, item.category, item.color, item.size === ONE_SIZE ? null : item.size].filter((part) => part !== null && part !== "").join(" ");
}

export interface InventoryTotals {
  rows: number;
  pieces: number;
  out: number;
  places: number;
  toReview: number;
}

export function inventoryTotals(items: Array<Pick<InventoryFields, "qty" | "location"> & { reasons: ReviewReason[] }>): InventoryTotals {
  return {
    rows: items.length,
    pieces: items.reduce((sum, item) => sum + item.qty, 0),
    out: items.filter((item) => item.qty === 0).length,
    places: new Set(items.map((item) => item.location).filter((location) => location !== null)).size,
    toReview: items.filter((item) => item.reasons.length > 0).length,
  };
}

/** Rows grouped by location in box order, each group sorted the way the shelves are read. */
export function groupByLocation<T extends Pick<InventoryFields, "location" | "category" | "brand" | "style" | "color" | "size">>(items: T[]): Array<{ location: string | null; items: T[] }> {
  const groups = new Map<string | null, T[]>();
  for (const item of items) groups.set(item.location, [...(groups.get(item.location) ?? []), item]);
  const text = (value: string | null) => value ?? "";
  return [...groups.entries()]
    .sort((a, b) => compareLocations(a[0], b[0]))
    .map(([location, list]) => ({
      location,
      items: [...list].sort(
        (a, b) =>
          a.category.localeCompare(b.category) ||
          text(a.brand).localeCompare(text(b.brand)) ||
          text(a.style).localeCompare(text(b.style)) ||
          a.color.localeCompare(b.color) ||
          sizeRank(a.size) - sizeRank(b.size) ||
          a.size.localeCompare(b.size),
      ),
    }));
}

/** The S&S search for an item's style number, so staff can compare with supplier stock on the Blanks page. */
export function blanksSearchFor(style: string | null): string | null {
  return hasStyleNumber(style) && style !== null ? `/admin/blanks?q=${encodeURIComponent(style)}` : null;
}
