import { readAddress } from "@/domain/address";
import { DUE_DAY_OPTIONS, parseDollars, type InvoiceDraft, type InvoiceItem, type ItemKind, type Problem } from "@/domain/invoice";
import type { InvoiceRow } from "@/server/invoice-db";

import { addressFromForm } from "../address-fields";

/**
 * The draft invoice's form: what it shows for a saved draft, and what it says once typed in. Saving and
 * the live preview both read it here, so the page can't show a total that saving would not give.
 */

const MAX_ITEM_ROWS = 40;

export const formText = (formData: FormData, name: string, max: number): string => (formData.get(name) ?? "").toString().replace(/\r/g, "").trim().slice(0, max);
const orNull = (value: string): string | null => (value === "" ? null : value);
const dollars = (cents: number | null | undefined): string => (cents === null || cents === undefined ? "" : (cents / 100).toFixed(2));

/** Something typed that can't be saved as it is. */
export interface Mistake {
  field: string;
  text: string;
}

const EXTRAS: Array<{ field: string; kind: ItemKind; label: string }> = [
  { field: "setupFee", kind: "setup", label: "Setup fee" },
  { field: "shipping", kind: "shipping", label: "Shipping" },
  { field: "discount", kind: "discount", label: "Discount" },
];

/** The line items as typed. `rows` gives, for each item, the row it was typed in, or the name of its field. */
export function readItems(formData: FormData): { items: InvoiceItem[]; rows: Array<number | string>; mistakes: Mistake[] } {
  const items: InvoiceItem[] = [];
  const rows: Array<number | string> = [];
  const mistakes: Mistake[] = [];
  for (let index = 0; index < MAX_ITEM_ROWS; index += 1) {
    if (!formData.has(`desc_${index}`)) break;
    const description = formText(formData, `desc_${index}`, 120).replace(/\s+/g, " ");
    const quantityText = formText(formData, `qty_${index}`, 8);
    const priceText = formText(formData, `price_${index}`, 14);
    if (description === "" && quantityText === "" && priceText === "") continue;
    const unitCents = priceText === "" ? null : parseDollars(priceText);
    if (description === "") mistakes.push({ field: `desc_${index}`, text: `Line ${index + 1} needs a description.` });
    if (priceText !== "" && unitCents === null) mistakes.push({ field: `price_${index}`, text: `The price on line ${index + 1} should be a plain amount, like 12.50.` });
    items.push({
      kind: "item",
      description,
      style: orNull(formText(formData, `style_${index}`, 80).replace(/\s+/g, " ")),
      quantity: /^\d{1,6}$/.test(quantityText) ? Number(quantityText) : 0,
      unitCents,
      priceSource: unitCents === null ? null : "staff",
      fromEmail: formData.get(`from_${index}`) === "email",
    });
    rows.push(index);
  }
  for (const { field, kind, label } of EXTRAS) {
    const amountText = formText(formData, field, 14);
    if (amountText === "") continue;
    const cents = parseDollars(amountText);
    if (cents === null) mistakes.push({ field, text: `${label} should be a plain amount, like 12.50.` });
    else if (cents > 0) {
      items.push({ kind, description: label, style: null, quantity: 1, unitCents: cents, priceSource: "staff", fromEmail: false });
      rows.push(field);
    }
  }
  return { items, rows, mistakes };
}

/** Sales tax as typed. */
export function readTax(formData: FormData): { taxTreatment: "none" | "added" | null; taxCents: number | null; mistakes: Mistake[] } {
  const chosen = formData.get("taxTreatment");
  const taxTreatment = chosen === "none" || chosen === "added" ? chosen : null;
  const typed = formText(formData, "taxAmount", 14);
  const taxCents = taxTreatment === "added" && typed !== "" ? parseDollars(typed) : null;
  return { taxTreatment, taxCents, mistakes: taxTreatment === "added" && typed !== "" && taxCents === null ? [{ field: "taxAmount", text: "Sales tax should be a plain amount, like 12.50." }] : [] };
}

export function readFulfillment(formData: FormData): "pickup" | "shipping" | null {
  const chosen = formData.get("fulfillment");
  return chosen === "pickup" || chosen === "shipping" ? chosen : null;
}

export function readDueDays(formData: FormData): number | null {
  const days = Number(formData.get("dueDays"));
  return DUE_DAY_OPTIONS.find((option) => option === days) ?? null;
}

/** The row each saved item is shown in, as readItems gives them. */
export function savedRows(items: InvoiceItem[]): Array<number | string> {
  let row = 0;
  return items.map((item) => (item.kind === "item" ? row++ : (EXTRAS.find((extra) => extra.kind === item.kind)?.field ?? "items")));
}

/** What a saved draft fills the form with, by field name. */
export function draftFields(invoice: InvoiceRow): Record<string, string> {
  const fields: Record<string, string> = {
    fulfillment: invoice.fulfillment ?? "",
    deadline: invoice.deadline ?? "",
    decoration: invoice.decoration ?? "",
    customerId: invoice.customer_id ?? "",
    customerName: invoice.customer_name ?? "",
    customerCompany: invoice.customer_company ?? "",
    customerEmail: invoice.customer_email ?? "",
    customerPhone: invoice.customer_phone ?? "",
    addressLine1: invoice.customer_address_line1 ?? "",
    addressLine2: invoice.customer_address_line2 ?? "",
    addressCity: invoice.customer_city ?? "",
    addressState: invoice.customer_state ?? "",
    addressZip: invoice.customer_postal_code ?? "",
    dueDays: invoice.due_days === null ? "" : String(invoice.due_days),
    notes: invoice.notes ?? "",
  };
  // A quote's lines and tax are shown, not edited.
  if (invoice.source === "quote") return fields;
  fields.taxTreatment = invoice.tax_treatment ?? "";
  fields.taxAmount = dollars(invoice.tax_cents);
  const rows = savedRows(invoice.items);
  invoice.items.forEach((item, index) => {
    const row = rows[index];
    if (typeof row === "string") {
      fields[row] = dollars(item.unitCents);
      return;
    }
    fields[`desc_${row}`] = item.description;
    fields[`style_${row}`] = item.style ?? "";
    fields[`qty_${row}`] = String(item.quantity);
    fields[`price_${row}`] = dollars(item.unitCents);
  });
  return fields;
}

const PLAIN_FIELDS = ["fulfillment", "deadline", "decoration", "customerId", "customerName", "customerCompany", "customerEmail", "customerPhone", "addressLine1", "addressLine2", "addressCity", "addressState", "addressZip", "dueDays", "notes"];
/** The parts of a line that staff type. */
const lineKey = (items: InvoiceItem[]) => JSON.stringify(items.map((item) => [item.kind, item.description, item.style, item.quantity, item.unitCents]));

/** True when saving the form would change the draft. "12" and "12.00" are the same price, so they don't count. */
export function isChanged(formData: FormData, fields: Record<string, string>, saved: InvoiceDraft): boolean {
  const same = (name: string) => {
    const [typed, before] = [formText(formData, name, 1000), (fields[name] ?? "").replace(/\r/g, "").trim()];
    return name === "customerEmail" ? typed.toLowerCase() === before.toLowerCase() : typed === before;
  };
  if (!PLAIN_FIELDS.every(same)) return true;
  if (saved.source === "quote") return false;
  const lines = readItems(formData);
  const tax = readTax(formData);
  if (lines.mistakes.length > 0 || tax.mistakes.length > 0) return true;
  return lineKey(lines.items) !== lineKey(saved.items) || tax.taxTreatment !== saved.taxTreatment || (tax.taxTreatment === "added" && tax.taxCents !== saved.taxCents);
}

/** The draft as it would be if the form were saved now. */
export function readDraft(
  formData: FormData,
  saved: InvoiceDraft,
  savedCustomerId: string,
  customers: Record<string, { name: string | null; email: string | null }>,
): { draft: InvoiceDraft; rows: Array<number | string>; mistakes: Mistake[] } {
  const fromQuote = saved.source === "quote";
  const chosen = (formData.get("customerId") ?? "").toString();
  // A customer picked from the list keeps their own details.
  const picked = chosen !== savedCustomerId ? customers[chosen] : undefined;
  const address = picked ? null : readAddress(addressFromForm(formData));
  const lines = fromQuote ? { items: saved.items, rows: savedRows(saved.items), mistakes: [] } : readItems(formData);
  const tax = fromQuote ? { taxTreatment: saved.taxTreatment, taxCents: saved.taxCents, mistakes: [] } : readTax(formData);
  return {
    draft: {
      ...saved,
      customerName: picked ? picked.name : orNull(formText(formData, "customerName", 80)),
      customerEmail: picked ? picked.email : orNull(formText(formData, "customerEmail", 120)),
      items: lines.items,
      fulfillment: readFulfillment(formData),
      taxTreatment: tax.taxTreatment,
      taxCents: tax.taxCents,
      dueDays: readDueDays(formData),
      deadline: orNull(formText(formData, "deadline", 120)),
    },
    rows: lines.rows,
    mistakes: [
      ...(address === "bad-zip" ? [{ field: "addressZip", text: "That ZIP code doesn't look right. Use 5 digits, like 92408." }] : []),
      ...(address === "bad-state" ? [{ field: "addressState", text: "Pick the state from the list." }] : []),
      ...lines.mistakes,
      ...tax.mistakes,
    ],
  };
}

export const SECTIONS = { order: "Order", customer: "Customer", items: "Line items", terms: "Tax and terms", files: "Files" } as const;
export type Section = keyof typeof SECTIONS;

/** The id of a form field on the page. */
export const fieldId = (name: string): string => `field-${name}`;

/** Where on the page a problem is fixed. */
export function problemPlace(problem: Pick<Problem, "field" | "item">, rows: Array<number | string>, fromQuote: boolean): { section: Section | null; field: string | null } {
  switch (problem.field) {
    case "customerName":
    case "customerEmail":
      return { section: "customer", field: problem.field };
    case "fulfillment":
    case "deadline":
      return { section: "order", field: problem.field };
    case "dueDays":
      return { section: "terms", field: "dueDays" };
    case "tax":
    case "taxAmount":
      return { section: "terms", field: fromQuote ? null : problem.field === "tax" ? "taxTreatment" : "taxAmount" };
    case "review":
      return { section: null, field: "review" };
    case "items":
      return { section: "items", field: fromQuote ? null : "desc_0" };
    default: {
      const row = problem.item === undefined ? undefined : rows[problem.item];
      if (fromQuote || row === undefined) return { section: "items", field: null };
      if (typeof row === "string") return { section: "items", field: row };
      return { section: "items", field: `${{ quantity: "qty", price: "price", style: "style" }[problem.field]}_${row}` };
    }
  }
}
