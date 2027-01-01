/**
 * Invoice rules with no database or network in them, so they can be unit tested.
 *
 * Money is whole cents everywhere. A price that nobody has confirmed is null, never zero and never a
 * guess: an invoice with a null price cannot be finalized.
 */

export const INVOICE_STATUSES = ["draft", "open", "paid", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export type InvoiceSource = "manual" | "quote" | "email" | "text";

/** What an email on the thread is, as far as the reader could tell. */
export const EMAIL_KINDS = ["order", "repeat-order", "quote-request", "change", "follow-up", "other"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export const EMAIL_KIND_LABELS: Record<EmailKind, string> = {
  order: "New order",
  "repeat-order": "Repeat order",
  "quote-request": "Quote request",
  change: "Change to an order",
  "follow-up": "Pickup or payment follow-up",
  other: "Not sure",
};

export type ItemKind = "item" | "setup" | "shipping" | "discount";

export interface InvoiceItem {
  kind: ItemKind;
  description: string;
  /** The product style (for a cap, the cap style). Staff confirm it; it is never filled in by a guess. */
  style: string | null;
  quantity: number;
  /** Null until a person, or an approved quote, sets it. A discount is stored as a positive amount. */
  unitCents: number | null;
  /** Where the price came from. */
  priceSource: "staff" | "quote" | null;
  /** True for a line read from a customer's email, which must have its style confirmed by staff. */
  fromEmail: boolean;
  /** The garment size or sizes, as staff typed them. Older lines have none. */
  size?: string | null;
  /** The thread color for the decoration, as staff typed it. Older lines have none. */
  threadColor?: string | null;
  /** True when the customer brings the item and the shop only decorates it. */
  customerSupplied?: boolean;
  /** The shirt (garment) color, picked from SHIRT_COLORS. Older lines have none. */
  shirtColor?: string | null;
}

/** The basic shirt colors staff pick from while preparing an invoice. */
export const SHIRT_COLORS = ["White", "Black", "Gray", "Red", "Blue", "Navy", "Yellow", "Green", "Orange", "Purple"] as const;
export type ShirtColor = (typeof SHIRT_COLORS)[number];

export function isShirtColor(value: unknown): value is ShirtColor {
  return typeof value === "string" && (SHIRT_COLORS as readonly string[]).includes(value);
}

/** The number of pieces in the whole order: the quantities of the item lines (not setup, shipping or discount). */
export function totalPieces(items: readonly Pick<InvoiceItem, "kind" | "quantity">[]): number {
  return items.reduce((sum, item) => (item.kind === "item" ? sum + item.quantity : sum), 0);
}

export const TAX_TREATMENTS = ["none", "added", "in-quote"] as const;
export type TaxTreatment = (typeof TAX_TREATMENTS)[number];

export const TAX_LABELS: Record<TaxTreatment, string> = {
  none: "No sales tax on this invoice",
  added: "Sales tax added",
  "in-quote": "As approved on the quote (any tax is inside the quote's other charges)",
};

export const DUE_DAY_OPTIONS = [1, 7, 14, 30] as const;

/** Due date used when staff don't pick one: the day after the invoice is finalized. */
export const DEFAULT_DUE_DAYS = 1;

/**
 * Payment terms: whether the customer is to pay the whole invoice up front or a deposit first. A label for
 * staff and the customer; it does not change the amount, and it never marks anything paid.
 */
export const PAYMENT_TERMS = ["full", "deposit"] as const;
export type PaymentTerms = (typeof PAYMENT_TERMS)[number];

export const PAYMENT_TERMS_LABELS: Record<PaymentTerms, string> = {
  full: "Pay in full",
  deposit: "Deposit first",
};

/** How a payment recorded by staff came in. The site never takes these payments itself; Stripe records them. */
export const PAYMENT_METHODS = ["Cash", "Zelle", "Tap to pay", "Clover", "Check", "Other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** The words for how an invoice was paid, for the receipt: "Cash: receipt 12" for one payment, each with its amount for several. */
export function paidNote(payments: Array<{ amountCents: number; method: string; note: string | null }>): string {
  const one = (payment: { method: string; note: string | null }) => [payment.method, payment.note].filter(Boolean).join(": ");
  const [only] = payments;
  if (payments.length === 1 && only) return one(only).slice(0, 160);
  return payments
    .map((payment) => `${one(payment)} ${formatCents(payment.amountCents)}`)
    .join("; ")
    .slice(0, 160);
}

/** How the work is decorated. Stored in the invoice's decoration field. */
export const DECORATION_TYPES = ["DTF", "Embroidery"] as const;

/**
 * Sales tax on the goods and the setup fee, less any discount, at the given rate. Shipping is not
 * taxed. Whole-number arithmetic, so a half cent rounds up, the same as on quotes.
 * Null when a price is missing.
 */
export function salesTaxCents(items: InvoiceItem[], rate: number): number | null {
  let taxable = 0;
  for (const item of items) {
    if (item.kind === "shipping") continue;
    const line = lineCents(item);
    if (line === null) return null;
    taxable += item.kind === "discount" ? -line : line;
  }
  return Math.round((Math.max(0, taxable) * Math.round(rate * 100_000)) / 100_000);
}

export interface InvoiceDraft {
  status: InvoiceStatus;
  source: InvoiceSource;
  customerName: string | null;
  customerEmail: string | null;
  items: InvoiceItem[];
  fulfillment: "pickup" | "shipping" | null;
  taxTreatment: TaxTreatment | null;
  taxCents: number | null;
  dueDays: number | null;
  /** Paid in full or a deposit. Null on drafts saved before this was asked. */
  paymentTerms?: PaymentTerms | null;
  /** The customer's own words for when they need it. Shown to staff; never turned into a promise. */
  deadline: string | null;
  /** True until a person has checked an email draft against the email. */
  needsReview: boolean;
  emailKind: EmailKind | null;
}

export interface Totals {
  /** Items, setup and shipping, before any discount. Null when a price is missing. */
  subtotalCents: number | null;
  discountCents: number;
  taxCents: number;
  totalCents: number | null;
}

export function lineCents(item: InvoiceItem): number | null {
  return item.unitCents === null ? null : item.unitCents * item.quantity;
}

export function totals(draft: Pick<InvoiceDraft, "items" | "taxTreatment" | "taxCents">): Totals {
  let subtotal: number | null = 0;
  let discount = 0;
  for (const item of draft.items) {
    const line = lineCents(item);
    if (item.kind === "discount") discount += line ?? 0;
    else if (line === null) subtotal = null;
    else if (subtotal !== null) subtotal += line;
  }
  const tax = draft.taxTreatment === "added" ? (draft.taxCents ?? 0) : 0;
  return { subtotalCents: subtotal, discountCents: discount, taxCents: tax, totalCents: subtotal === null ? null : subtotal - discount + tax };
}

/** What on the draft a problem is about, so the page can link to it. */
export type ProblemField = "customerName" | "customerEmail" | "items" | "quantity" | "price" | "style" | "fulfillment" | "deadline" | "tax" | "dueDays" | "paymentTerms" | "review";

export interface Problem {
  /** Blocking problems stop finalization. Notes are for staff to read. */
  blocking: boolean;
  text: string;
  field: ProblemField;
  /** Which of the draft's items, for a quantity, price or style. */
  item?: number;
}

function itemName(item: InvoiceItem): string {
  return `${item.quantity} ${item.description}`.trim();
}

/** Everything staff must confirm before this draft can be finalized, plus notes worth reading. */
export function problems(draft: InvoiceDraft): Problem[] {
  const list: Problem[] = [];
  const block = (field: ProblemField, text: string, item?: number) => list.push({ blocking: true, text, field, item });
  const note = (field: ProblemField, text: string, item?: number) => list.push({ blocking: false, text, field, item });

  if (!draft.customerName) block("customerName", "Add the customer's name.");
  const goods = draft.items.filter((item) => item.kind === "item");
  if (goods.length === 0) block("items", "Add at least one line item.");
  for (const [index, item] of draft.items.entries()) {
    if (item.kind !== "discount" && item.quantity <= 0) block("quantity", `Enter a quantity for "${item.description}".`, index);
    if (item.unitCents === null) block("price", `Confirm the price for ${itemName(item)}. No price was given, and one is never guessed.`, index);
    else if (item.kind === "item" && item.unitCents <= 0) block("price", `The price for ${itemName(item)} must be above zero.`, index);
    if (item.kind === "item" && item.fromEmail && !item.style) block("style", `Confirm the style for ${itemName(item)}. The email did not say which one.`, index);
  }
  if (draft.fulfillment === null) block("fulfillment", "Choose pickup or shipping.");
  if (draft.taxTreatment === null) block("tax", "Choose how sales tax is handled on this invoice.");
  if (draft.taxTreatment === "added" && (draft.taxCents === null || draft.taxCents <= 0)) block("tax", "Sales tax is worked out once every price is in. Save again, or untick sales tax.");
  if (draft.dueDays === null) block("dueDays", "Choose when payment is due.");
  if (draft.paymentTerms === null) block("paymentTerms", "Choose the payment terms: pay in full or deposit first.");
  if (draft.needsReview) {
    block(
      "review",
      draft.source === "text"
        ? "This draft was read from a text conversation. Check the items, quantities and prices against it and mark it reviewed."
        : draft.emailKind === "quote-request" || draft.emailKind === "other" || draft.emailKind === "follow-up"
        ? "This came from an email that did not clearly place an order. Check it against the email and confirm the customer has ordered."
        : "This draft was read from an email. Check it against the email and mark it reviewed.",
    );
  }
  const sum = totals(draft);
  if (sum.totalCents !== null && sum.totalCents <= 0) block("items", "The total must be above zero.");
  if (draft.source === "text") {
    for (const [index, item] of draft.items.entries()) {
      if (item.kind === "item" && !item.style && !item.customerSupplied) note("style", `No style was given for ${itemName(item)}. Add it if we are supplying the garment.`, index);
    }
    if (!draft.deadline) note("deadline", "The conversation gave no deadline. Confirm one with the customer if it matters.");
  }
  if (draft.source === "email" && !draft.deadline) note("deadline", "The email gave no deadline. Confirm one with the customer if it matters.");
  if (!draft.customerEmail) note("customerEmail", "No email address on file, so Stripe cannot email this invoice. You can still copy the payment link.");
  return list;
}

export function canFinalize(draft: InvoiceDraft): boolean {
  return draft.status === "draft" && problems(draft).every((problem) => !problem.blocking);
}

/** "12.50" or "$1,200" to cents. Null for blank or anything that is not a plain amount. */
export function parseDollars(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

export function formatCents(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

/** The text of one line on the Stripe invoice. */
export function stripeLineDescription(item: InvoiceItem): string {
  const details = [item.style, item.shirtColor ? `color ${item.shirtColor}` : null, item.size ? `size ${item.size}` : null, item.threadColor ? `${item.threadColor} thread` : null, item.customerSupplied ? "customer supplied" : null].filter(Boolean);
  const name = details.length > 0 ? `${item.description} (${details.join(", ")})` : item.description;
  if (item.kind !== "item" || item.unitCents === null) return name.slice(0, 250);
  return `${item.quantity} × ${name} at ${formatCents(item.unitCents)} each`.slice(0, 250);
}

/** One line read from an email: what and how many. It carries no price and no style. */
export interface ExtractedItem {
  description: string;
  quantity: number;
}

const key = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Folds the lines read from the latest email into a draft's lines. Prices and styles that staff
 * entered are kept. Nothing is removed automatically: a line the customer no longer mentions stays
 * for staff to delete. Returns the new lines and whether anything changed.
 */
export function mergeEmailItems(current: InvoiceItem[], extracted: ExtractedItem[]): { items: InvoiceItem[]; changed: boolean } {
  const items = current.map((item) => ({ ...item }));
  let changed = false;
  for (const found of extracted) {
    const match =
      items.find((item) => item.kind === "item" && key(item.description) === key(found.description)) ??
      // A follow-up often changes only the number ("make it 100"), so fall back to the last word: the noun.
      items.find((item) => item.kind === "item" && item.fromEmail && key(item.description).split(" ").at(-1) === key(found.description).split(" ").at(-1));
    if (match) {
      if (match.quantity !== found.quantity) {
        match.quantity = found.quantity;
        changed = true;
      }
      if (key(match.description) !== key(found.description)) {
        match.description = found.description;
        changed = true;
      }
    } else {
      items.push({ kind: "item", description: found.description, style: null, quantity: found.quantity, unitCents: null, priceSource: null, fromEmail: true });
      changed = true;
    }
  }
  return { items, changed };
}

/** Raw reading of an email thread, before it is checked against the text. */
export interface RawReading {
  kind: string;
  items: Array<{ description: string; quantity: number }>;
  decoration: string | null;
  deadline: string | null;
  fulfillment: string | null;
  saysRepeat: boolean;
}

export interface Reading {
  kind: EmailKind;
  items: ExtractedItem[];
  decoration: string | null;
  /** The customer's own words, found in the email. */
  deadline: string | null;
  fulfillment: "pickup" | "shipping" | null;
}

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, " ");

/** Keeps what the reader quoted only if it really is in the text, word for word. */
export function checkQuote(said: string | null, text: string, max: number): string | null {
  const quoted = said?.replace(/\s+/g, " ").trim() ?? "";
  return quoted !== "" && squash(text).includes(quoted.toLowerCase()) ? quoted.slice(0, max) : null;
}

/** Keeps pickup or shipping only if the text mentions it. */
export function checkFulfillment(said: string | null, text: string): "pickup" | "shipping" | null {
  const lower = squash(text);
  if (said === "pickup" && /pick\s?-?up|picking up|come by|swing by/.test(lower)) return "pickup";
  if (said === "shipping" && /\bship|deliver|mail it|send (it|them) to/.test(lower)) return "shipping";
  return null;
}

/**
 * Keeps only what the email text supports. A quantity must appear in the email as a number, a
 * deadline must be the customer's own words, and pickup or shipping must be mentioned. Anything
 * else is dropped, so staff are asked instead of shown a guess.
 */
export function checkReading(raw: RawReading, emailText: string): Reading {
  const text = squash(emailText);
  const numbers = new Set((text.match(/\d[\d,]*/g) ?? []).map((value) => Number(value.replace(/,/g, ""))));
  const items = raw.items
    .filter((item) => Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 100_000 && numbers.has(item.quantity))
    .map((item) => ({ description: item.description.replace(/\s+/g, " ").trim().slice(0, 120), quantity: item.quantity }))
    .filter((item) => item.description !== "" && !/\$|\d+\.\d{2}/.test(item.description))
    .slice(0, 20);
  const deadline = checkQuote(raw.deadline, text, 120);
  const fulfillment = checkFulfillment(raw.fulfillment, text);
  const kind = EMAIL_KINDS.find((option) => option === raw.kind) ?? "other";
  const decoration = raw.decoration ? raw.decoration.replace(/\s+/g, " ").trim().slice(0, 200) : null;
  return { kind, items, decoration: decoration && !/\$\s?\d/.test(decoration) ? decoration : null, deadline, fulfillment };
}
