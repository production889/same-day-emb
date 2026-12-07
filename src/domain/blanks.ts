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
}

export interface BlankGrid {
  sizes: string[];
  colors: Array<{ name: string; cells: Array<BlankSku | null>; totalQty: number }>;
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
    }));
  return { sizes, colors };
}
