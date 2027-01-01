import { lineCents, PAYMENT_TERMS_LABELS, totalPieces, totals, type InvoiceDraft, type InvoiceItem, type InvoiceStatus, type PaymentTerms, type TaxTreatment } from "./invoice";

/**
 * What a finished invoice shows the customer, worked out once and drawn twice: as the PDF and as the page
 * preview. It only repeats prices already on the invoice; it never works one out.
 */
export interface InvoiceDocument {
  number: string;
  /** "Dec 23, 2026": the day the invoice was finalized. */
  date: string;
  /** "Dec 24, 2026", or "On receipt" when no due date was set. */
  due: string;
  status: InvoiceStatus;
  billTo: { name: string; lines: string[] };
  rows: DocumentRow[];
  /** The number of pieces in the whole order. */
  pieces: number;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  /** The payment terms, "Pay in full" or "Deposit first", when staff chose one. */
  terms: string | null;
  notes: string | null;
  /** Invoice Details: printed under the title, and with the number. */
  headline: string | null;
  poNumber: string | null;
}

export interface DocumentRow {
  title: string;
  /** Style, size, thread color and the like, one per line. */
  details: string[];
  quantity: number;
  unitCents: number | null;
  /** Negative for a discount. */
  amountCents: number | null;
}

/** The invoice fields the document is made from (an invoice row from the database fits). */
export interface DocumentSource {
  number: string;
  stripe_number: string | null;
  status: InvoiceStatus;
  created_at: string;
  finalized_at: string | null;
  due_days: number | null;
  items: InvoiceItem[];
  tax_treatment: TaxTreatment | null;
  tax_cents: number | null;
  total_cents: number | null;
  amount_paid_cents: number | null;
  payment_terms: PaymentTerms | null;
  notes: string | null;
  headline?: string | null;
  po_number?: string | null;
  customer_name: string | null;
  customer_company: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  customer_address_line1: string | null;
  customer_address_line2: string | null;
  customer_city: string | null;
  customer_state: string | null;
  customer_postal_code: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Dec 23, 2026" in the shop's time zone. */
export function documentDay(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" }).format(new Date(iso));
}

/** "+19095550123" as "909-555-0123"; anything else as typed. */
export function documentPhone(phone: string): string {
  const match = phone.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : phone;
}

/** "INV0024", or Stripe's own number once Stripe has given one. */
export function invoiceNumber(source: Pick<DocumentSource, "number" | "stripe_number">): string {
  return source.stripe_number ?? `INV${source.number.padStart(4, "0")}`;
}

function rowFor(item: InvoiceItem): DocumentRow {
  const line = lineCents(item);
  const details = [
    item.style ? `Style: ${item.style}` : null,
    item.shirtColor ? `Shirt color: ${item.shirtColor}` : null,
    item.size ? `Sizes: ${item.size}` : null,
    item.threadColor ? `Thread color: ${item.threadColor}` : null,
    item.customerSupplied ? "Customer's own item" : null,
  ].filter((detail): detail is string => detail !== null);
  return {
    title: item.description || (item.kind === "setup" ? "Setup" : item.kind === "shipping" ? "Shipping" : item.kind === "discount" ? "Discount" : "Item"),
    details,
    quantity: item.quantity,
    unitCents: item.unitCents,
    amountCents: line === null ? null : item.kind === "discount" ? -line : line,
  };
}

export function invoiceDocument(source: DocumentSource): InvoiceDocument {
  const draft: Pick<InvoiceDraft, "items" | "taxTreatment" | "taxCents"> = { items: source.items, taxTreatment: source.tax_treatment, taxCents: source.tax_cents };
  const sum = totals(draft);
  const totalCents = source.total_cents ?? sum.totalCents ?? 0;
  const paidCents = source.status === "paid" ? (source.amount_paid_cents ?? totalCents) : (source.amount_paid_cents ?? 0);
  const dated = source.finalized_at ?? source.created_at;
  const address = [
    source.customer_address_line1,
    source.customer_address_line2,
    [source.customer_city, [source.customer_state, source.customer_postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", "),
  ].filter((line): line is string => Boolean(line));
  const name =
    source.customer_name && source.customer_company
      ? `${source.customer_name} (${source.customer_company})`
      : (source.customer_name ?? source.customer_company ?? "No name on file");

  return {
    number: invoiceNumber(source),
    date: documentDay(dated),
    due: source.due_days === null ? "On receipt" : documentDay(new Date(new Date(dated).getTime() + source.due_days * DAY_MS).toISOString()),
    status: source.status,
    billTo: { name, lines: [...address, source.customer_phone ? documentPhone(source.customer_phone) : null, source.customer_email].filter((line): line is string => Boolean(line)) },
    rows: source.items.map(rowFor),
    subtotalCents: sum.subtotalCents ?? 0,
    pieces: totalPieces(source.items),
    discountCents: sum.discountCents,
    taxCents: sum.taxCents,
    totalCents,
    paidCents,
    balanceCents: source.status === "paid" || source.status === "void" ? 0 : Math.max(0, totalCents - paidCents),
    terms: source.payment_terms ? PAYMENT_TERMS_LABELS[source.payment_terms] : null,
    notes: source.notes?.trim() || null,
    headline: source.headline?.trim() || null,
    poNumber: source.po_number?.trim() || null,
  };
}
