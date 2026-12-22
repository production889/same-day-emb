/**
 * "@invoice" typed in a reply to a customer: finding it, and checking what the reader says about the
 * conversation before any of it reaches a draft invoice. No database or network here.
 */

import { checkFulfillment, checkQuote, type InvoiceItem } from "./invoice";

const COMMAND = /(?<![\p{L}\p{N}._%+-])@invoices?(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])/giu;

/** Takes "@invoice" out of what staff wrote, so the customer never sees it. An email address is left alone. */
export function takeInvoiceCommand(body: string): { body: string; invoice: boolean } {
  const without = body.replace(COMMAND, "");
  if (without === body) return { body, invoice: false };
  return { body: without.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([.,!?;:]|\n|$)/g, "$1").trim(), invoice: true };
}

export interface ConversationLine {
  /** team: a person at the shop wrote it. auto: the AI, the owner's assistant or a standard message. */
  from: "customer" | "team" | "note" | "auto";
  at: string;
  body: string;
  pictures: number;
}

const SPEAKERS: Record<ConversationLine["from"], string> = { customer: "CUSTOMER", team: "SHOP STAFF", note: "STAFF INTERNAL NOTE", auto: "AUTOMATIC MESSAGE" };

/** The conversation as the reader sees it. The oldest part is dropped when it is too long. */
export function conversationText(lines: ConversationLine[], maxChars: number): string {
  const kept: string[] = [];
  let size = 0;
  for (const line of [...lines].reverse()) {
    const text = `[${line.at}] ${SPEAKERS[line.from]}: ${line.body}${line.pictures > 0 ? ` (${line.pictures} picture(s) attached)` : ""}`;
    size += text.length + 1;
    if (size > maxChars && kept.length > 0) break;
    kept.unshift(text);
  }
  return kept.join("\n");
}

/** The reader's answer, before it is checked. Amounts are the words staff used, like "$12.50". */
export interface RawTextOrder {
  items: Array<{ description: string; style: string | null; quantity: number | null; sizeCounts: number[]; priceEach: string | null }>;
  setupFee: string | null;
  shipping: string | null;
  discount: string | null;
  decoration: string | null;
  deadline: string | null;
  fulfillment: string;
  customerName: string | null;
  customerEmail: string | null;
}

export interface TextOrder {
  items: InvoiceItem[];
  decoration: string | null;
  deadline: string | null;
  fulfillment: "pickup" | "shipping" | null;
  customerName: string | null;
  customerEmail: string | null;
}

const NUMBER_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** Every whole number written in the text, as digits or as a word up to twelve, and dozens. */
function numbersIn(text: string): Set<number> {
  const found = new Set((text.match(/\d[\d,]*/g) ?? []).map((value) => Number(value.replace(/,/g, ""))));
  NUMBER_WORDS.forEach((word, index) => {
    if (new RegExp(`\\b${word}\\b`).test(text)) found.add(index + 1);
  });
  for (const match of text.matchAll(/(?:\b(\d{1,3}|[a-z]+)\s+)?\bdozen\b/g)) {
    const count = /^\d+$/.test(match[1] ?? "") ? Number(match[1]) : NUMBER_WORDS.indexOf(match[1] ?? "") + 1;
    found.add(12 * (count || 1));
  }
  return found;
}

const cents = (amount: string) => Math.round(Number(amount.replace(/,/g, "")) * 100);

/** Amounts of money in the text: "$12", "12.50", "12 each", "12 dollars", "12/ea". A bare number is not a price. */
function amountsIn(text: string): Set<number> {
  const patterns = [
    /\$\s?(\d[\d,]*(?:\.\d{1,2})?)(?![\d.]*\d)/g,
    /(?<![\d.$,])(\d[\d,]*\.\d{2})(?![\d.]*\d)/g,
    /(?<![\d.$,])(\d[\d,]*(?:\.\d{1,2})?)\s*(?:(?:each|ea|apiece|a piece|dollars|bucks)\b|\/\s*[a-z]|per\s+[a-z])/g,
  ];
  return new Set(patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => cents(match[1] ?? ""))));
}

/**
 * Keeps only what the conversation supports. A price must be an amount a person at the shop wrote, in a
 * text or an internal note: never one from the customer, the AI or a standard message. A quantity nobody
 * wrote becomes 0, which staff have to fill in before the invoice can be finalized.
 */
export function checkTextOrder(raw: RawTextOrder, lines: ConversationLine[]): TextOrder {
  const lower = (wanted: Array<ConversationLine["from"]>) =>
    lines
      .filter((line) => wanted.includes(line.from))
      .map((line) => line.body.toLowerCase())
      .join("\n");
  const all = lower(["customer", "team", "note", "auto"]);
  const people = lower(["customer", "team", "note"]);
  const customer = lower(["customer"]);
  const staffAmounts = amountsIn(lower(["team", "note"]));
  const quantities = numbersIn(people);

  const price = (said: string | null): number | null => {
    const amount = /\d[\d,]*(?:\.\d{1,2})?/.exec(said ?? "")?.[0];
    if (amount === undefined) return null;
    const value = cents(amount);
    return value > 0 && staffAmounts.has(value) ? value : null;
  };

  const items: InvoiceItem[] = [];
  for (const item of raw.items.slice(0, 20)) {
    const description = item.description.replace(/\s+/g, " ").trim().slice(0, 120);
    if (description === "" || /\$|\d+\.\d{2}/.test(description)) continue;
    // "5 small, 10 medium" gives no total, so one that adds up from numbers that were written also counts.
    const addsUp = item.sizeCounts.length > 1 && item.sizeCounts.every((count) => quantities.has(count)) && item.sizeCounts.reduce((sum, count) => sum + count, 0) === item.quantity;
    const quantity = item.quantity !== null && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 100_000 && (addsUp || quantities.has(item.quantity)) ? item.quantity : 0;
    const unitCents = price(item.priceEach);
    items.push({ kind: "item", description, style: checkQuote(item.style, all, 80), quantity, unitCents, priceSource: unitCents === null ? null : "staff", fromEmail: false });
  }
  for (const [kind, description, said] of [
    ["setup", "Setup fee", raw.setupFee],
    ["shipping", "Shipping", raw.shipping],
    ["discount", "Discount", raw.discount],
  ] as const) {
    const unitCents = price(said);
    if (unitCents !== null) items.push({ kind, description, style: null, quantity: 1, unitCents, priceSource: "staff", fromEmail: false });
  }

  const decoration = raw.decoration?.replace(/\s+/g, " ").trim().slice(0, 200) || null;
  const email = checkQuote(raw.customerEmail, customer, 120)?.toLowerCase() ?? null;
  return {
    items,
    decoration: decoration && !/\$\s?\d/.test(decoration) ? decoration : null,
    deadline: checkQuote(raw.deadline, people, 120),
    fulfillment: checkFulfillment(raw.fulfillment, people),
    customerName: checkQuote(raw.customerName, people, 80),
    customerEmail: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
  };
}
