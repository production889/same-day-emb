/** One S&S product: a single color and size of a style, with stock and your price. */
export interface BlankSku {
  sku: string;
  colorName: string;
  sizeName: string;
  /** S&S's sort key for sizes (for example "B" for S, "C" for M). */
  sizeOrder: string;
  /** Pieces in stock across all S&S warehouses. */
  qty: number;
  /** Your price per piece from S&S, in cents. Null when S&S did not give one. */
  costCents: number | null;
  /** S&S's own path for the color's front photo ("Images/Color/..."), or null. Shown through /admin/blanks/image. */
  frontImage: string | null;
  /** S&S's path for the color's back photo, or null. */
  backImage?: string | null;
  /** S&S's path for the color swatch, or null. */
  swatchImage: string | null;
}

export interface BlankGrid {
  sizes: string[];
  colors: Array<{ name: string; cells: Array<BlankSku | null>; totalQty: number; frontImage: string | null; backImage: string | null; swatchImage: string | null }>;
}

/** Turns a dollar amount from S&S (a number like 3.12) into whole cents. */
export function dollarsToCents(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) : null;
}

/** Lays a style's products out as colors (rows) by sizes (columns), sizes in S&S's own order. */
export function toGrid(skus: BlankSku[]): BlankGrid {
  const sizeKeys = new Map<string, string>();
  for (const sku of skus) if (!sizeKeys.has(sku.sizeName)) sizeKeys.set(sku.sizeName, sku.sizeOrder);
  const sizes = [...sizeKeys.entries()].sort((a, b) => a[1].localeCompare(b[1], "en", { numeric: true }) || a[0].localeCompare(b[0])).map(([name]) => name);
  const byColor = new Map<string, BlankSku[]>();
  for (const sku of skus) byColor.set(sku.colorName, [...(byColor.get(sku.colorName) ?? []), sku]);
  const colors = [...byColor.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, list]) => ({
      name,
      cells: sizes.map((size) => list.find((sku) => sku.sizeName === size) ?? null),
      totalQty: list.reduce((sum, sku) => sum + sku.qty, 0),
      frontImage: list.find((sku) => sku.frontImage)?.frontImage ?? null,
      backImage: list.find((sku) => sku.backImage)?.backImage ?? null,
      swatchImage: list.find((sku) => sku.swatchImage)?.swatchImage ?? null,
    }));
  return { sizes, colors };
}

/** S&S image paths look like "Images/Color/17130_f_fm.jpg". Anything else is refused. */
export function isSsImagePath(path: string): boolean {
  return /^Images\/[A-Za-z0-9_\-/]{1,200}\.(jpe?g|png)$/i.test(path) && !path.includes("..") && !path.includes("//");
}

/** The address on this site that shows an S&S image (the site's rules allow only its own images). */
export function blankImageUrl(path: string | null): string | null {
  return path && isSsImagePath(path) ? `/admin/blanks/image?p=${encodeURIComponent(path)}` : null;
}

export const MAX_DESCRIPTION = 120;

/**
 * The invoice line for one color of a blank: "Black Gildan 5000 Heavy Cotton T-Shirt (S 10, M 12)".
 * It carries no price: staff type the price on the invoice.
 */
export function blankLine(style: { brandName: string; styleName: string; title: string }, color: string, sizes: Array<{ size: string; qty: number }>) {
  const picked = sizes.filter((entry) => Number.isInteger(entry.qty) && entry.qty > 0);
  const quantity = picked.reduce((sum, entry) => sum + entry.qty, 0);
  const breakdown = picked.length ? ` (${picked.map((entry) => `${entry.size} ${entry.qty}`).join(", ")})` : "";
  const name = `${color} ${style.brandName} ${style.styleName}`.replace(/\s+/g, " ").trim();
  const room = MAX_DESCRIPTION - name.length - breakdown.length - 1;
  const title = style.title && room >= 8 ? ` ${style.title.length > room ? `${style.title.slice(0, room - 1).trimEnd()}…` : style.title}` : "";
  return {
    description: `${name}${title}${breakdown}`.slice(0, MAX_DESCRIPTION),
    style: `${style.brandName} ${style.styleName}`.replace(/\s+/g, " ").trim().slice(0, 80),
    quantity,
  };
}
