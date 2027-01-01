import { z } from "zod";

/**
 * How every invoice looks, set by the owner on the Customize screen (after the Invoice Fly app): the
 * business details printed at the top, the terms printed at the end, the color, the logo size, the font
 * size and the line spacing. It changes how an invoice is drawn, never what it charges.
 */

export const LOGO_SIZES = ["small", "medium", "big", "huge"] as const;
export type LogoSize = (typeof LOGO_SIZES)[number];
export const LOGO_SIZE_LABELS: Record<LogoSize, string> = { small: "Small", medium: "Medium", big: "Big", huge: "Huge" };

export const FONT_SIZES = ["s", "m", "l", "xl"] as const;
export type FontSize = (typeof FONT_SIZES)[number];

export const LINE_SPACINGS = ["tight", "normal", "loose"] as const;
export type LineSpacing = (typeof LINE_SPACINGS)[number];
export const LINE_SPACING_LABELS: Record<LineSpacing, string> = { tight: "Tight", normal: "Normal", loose: "Loose" };

/** The brand lime the invoice started with, then common invoice colors to pick from. Any other color can be typed. */
export const COLOR_PRESETS = [
  "#daf762",
  "#0d1117",
  "#1f2937",
  "#1e40af",
  "#2563eb",
  "#0891b2",
  "#0d9488",
  "#16a34a",
  "#65a30d",
  "#ca8a04",
  "#ea580c",
  "#dc2626",
  "#be123c",
  "#db2777",
  "#9333ea",
  "#6d28d9",
] as const;

const HEX = /^#[0-9a-f]{6}$/;

export interface InvoiceLook {
  /** The name shown large across the invoice, like "Taylor Robles | Matrix Embroidery". */
  title: string;
  businessName: string;
  phone: string;
  email: string;
  address: string;
  website: string;
  /** Printed after the totals, as Invoice Fly prints terms and conditions. */
  terms: string;
  /** "#rrggbb", lower case. */
  color: string;
  /** Fades the color toward white across the table header, like Invoice Fly's gradient colors. */
  gradient: boolean;
  logoSize: LogoSize;
  fontSize: FontSize;
  lineSpacing: LineSpacing;
}

const LIMITS = { title: 80, businessName: 80, phone: 40, email: 120, address: 200, website: 120, terms: 4000 } as const;

const lookSchema = z.object({
  title: z.string().max(LIMITS.title),
  businessName: z.string().max(LIMITS.businessName),
  phone: z.string().max(LIMITS.phone),
  email: z.string().max(LIMITS.email),
  address: z.string().max(LIMITS.address),
  website: z.string().max(LIMITS.website),
  terms: z.string().max(LIMITS.terms),
  color: z.string().regex(HEX),
  gradient: z.boolean(),
  logoSize: z.enum(LOGO_SIZES),
  fontSize: z.enum(FONT_SIZES),
  lineSpacing: z.enum(LINE_SPACINGS),
});

/** What an invoice looks like before the owner customizes it: the details this site already has. */
export function defaultLook(shop: { name: string; phone: string; address: string }): InvoiceLook {
  return {
    title: shop.name,
    businessName: shop.name,
    phone: shop.phone,
    email: "",
    address: shop.address,
    website: "",
    terms: "",
    color: "#daf762",
    gradient: false,
    logoSize: "medium",
    fontSize: "m",
    lineSpacing: "normal",
  };
}

/** A stored look, with anything missing or wrong replaced by the default, one field at a time. */
export function readStoredLook(stored: unknown, fallback: InvoiceLook): InvoiceLook {
  const record = typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
  const look = { ...fallback };
  for (const key of Object.keys(fallback) as Array<keyof InvoiceLook>) {
    const field = lookSchema.shape[key].safeParse(record[key]);
    if (field.success) (look as Record<string, unknown>)[key] = field.data;
  }
  return look;
}

/**
 * Reads the fields the Customize screen posted onto the current look. Text is trimmed and cut to its
 * limit; a choice that isn't one of the options keeps the current one.
 */
export function readLookForm(form: { get(name: string): unknown }, current: InvoiceLook): InvoiceLook {
  const look = { ...current };
  for (const key of Object.keys(LIMITS) as Array<keyof typeof LIMITS>) {
    const value = form.get(key);
    if (typeof value === "string") look[key] = (key === "terms" ? value.replace(/\r\n/g, "\n") : value.replace(/\s+/g, " ")).trim().slice(0, LIMITS[key]);
  }
  const color = form.get("color");
  if (typeof color === "string" && HEX.test(color.toLowerCase())) look.color = color.toLowerCase();
  const gradient = form.get("gradient");
  if (gradient === "on" || gradient === "off") look.gradient = gradient === "on";
  const pick = <T extends string>(name: string, options: readonly T[], keep: T): T => options.find((option) => option === form.get(name)) ?? keep;
  look.logoSize = pick("logoSize", LOGO_SIZES, look.logoSize);
  look.fontSize = pick("fontSize", FONT_SIZES, look.fontSize);
  look.lineSpacing = pick("lineSpacing", LINE_SPACINGS, look.lineSpacing);
  return look;
}

/** The text color that reads on the chosen color: near-black on light colors, white on dark ones. */
export function textOn(hex: string): "#0d1117" | "#ffffff" {
  const [r, g, b] = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
  return luminance > 0.4 ? "#0d1117" : "#ffffff";
}

/** The color mixed toward white by `amount` (0 to 1), for the faded end of a gradient. */
export function lighten(hex: string, amount: number): string {
  const channel = (start: number) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16);
    return Math.round(value + (255 - value) * amount)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** The logo's height on the invoice, in points of the PDF (the page view scales the same steps). */
export const LOGO_HEIGHTS: Record<LogoSize, number> = { small: 28, medium: 44, big: 60, huge: 80 };
/** How much bigger or smaller the invoice's text is drawn. */
export const FONT_SCALES: Record<FontSize, number> = { s: 0.9, m: 1, l: 1.1, xl: 1.2 };
/** How much space is left between lines. */
export const SPACING_SCALES: Record<LineSpacing, number> = { tight: 0.85, normal: 1, loose: 1.25 };

/** PNG or JPEG only, recognized by their first bytes (not by the name or type the browser sent). */
export function logoType(bytes: Uint8Array): "image/png" | "image/jpeg" | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}
export const MAX_LOGO_BYTES = 1024 * 1024;

/** How far toward white a gradient fades by its right end (0 = no fade). */
export const GRADIENT_FADE = 0.35;
