import type { ProductCategory } from "@/config/pricing";
import type { DesignSpot, OwnItemKind } from "@/domain/pricing";
import type { DecorationMethod } from "@/domain/project";
import type { DeadlineTerms } from "@/domain/deadline-terms";

/**
 * One reliable order state (stage 1 of the order-chat handoff, docs/ORDER_STATE.md).
 *
 * An order is a list of line items. Each value carries where it came from, what the customer actually
 * said, and whether it is confirmed. A shop default is only ever an assumption: it can fill a gap, but it
 * can never be confirmed and never overwrite something the customer or staff said.
 *
 * Changes arrive as whole events and are applied all or nothing. Pure code, no I/O: nothing here is wired
 * into the live chat yet.
 */

export const FACT_STATUSES = ["proposed", "confirmed", "unknown", "corrected"] as const;
export type FactStatus = (typeof FACT_STATUSES)[number];

/** "default" is a shop default (an assumption); "legacy" was read from an older quote's flat columns. */
export const FACT_SOURCES = ["customer", "staff", "assistant", "default", "legacy"] as const;
export type FactSource = (typeof FACT_SOURCES)[number];

export interface Fact<T> {
  value: T | null;
  status: FactStatus;
  source: FactSource | null;
  /** The customer's or staff member's own words, kept as given. */
  said: string | null;
  /** The extractor's confidence, 0 to 1, when it gave one. */
  confidence: number | null;
}

export const SUPPLY_SOURCES = ["customer", "shop"] as const;
export type SupplySource = (typeof SUPPLY_SOURCES)[number];

export const FULFILLMENT_METHODS = ["pickup", "shipping"] as const;
export type FulfillmentMethod = (typeof FULFILLMENT_METHODS)[number];

/** Size label (as the customer wrote it, upper-cased) to piece count. */
export type SizeBreakdown = Record<string, number>;

export interface LineItem {
  id: string;
  supply: Fact<SupplySource>;
  category: Fact<ProductCategory>;
  /** The exact garment the customer asked for, such as "New Era 9FIFTY" or "crewneck sweatshirt". */
  style: Fact<string>;
  color: Fact<string>;
  quantity: Fact<number>;
  sizes: Fact<SizeBreakdown>;
  method: Fact<DecorationMethod>;
  placements: Fact<string[]>;
  designSpot: Fact<DesignSpot>;
  /** Only for customer-supplied items: what kind of item, for the own-item price rules. */
  ownItemKind: Fact<OwnItemKind>;
  notes: string | null;
  /** Bumped whenever this item changes, so a preview drawn for an older revision can be recognised. */
  revision: number;
}

export type ItemField = Exclude<keyof LineItem, "id" | "notes" | "revision">;

export interface OrderState {
  /** Bumped on every applied change. */
  revision: number;
  /** Bumped only when something that changes the price changes; an estimate is stale once this moves. */
  pricingRevision: number;
  items: LineItem[];
  deadline: Fact<DeadlineTerms>;
  fulfillment: Fact<FulfillmentMethod>;
  destinationZip: Fact<string>;
  forCompany: Fact<boolean>;
  /** The revision the customer confirmed an itemised summary for; null until they do. */
  summaryConfirmedRevision: number | null;
  /** Event ids already applied, so a duplicate delivery changes nothing. */
  appliedEventIds: string[];
}

export type OrderField = "deadline" | "fulfillment" | "destinationZip" | "forCompany";

type ItemValue<F extends ItemField> = LineItem[F] extends Fact<infer T> ? T : never;
type OrderValue<F extends OrderField> = OrderState[F] extends Fact<infer T> ? T : never;

export type Operation =
  | { op: "add-item"; id: string }
  | { op: "remove-item"; id: string }
  | { [F in ItemField]: { op: "set-item"; id: string; field: F; value: ItemValue<F> | null; said?: string | null; confidence?: number | null; confirm?: boolean } }[ItemField]
  | { [F in OrderField]: { op: "set-order"; field: F; value: OrderValue<F> | null; said?: string | null; confidence?: number | null; confirm?: boolean } }[OrderField]
  | { op: "set-notes"; id: string; notes: string | null }
  | { op: "confirm-summary" };

export interface ChangeEvent {
  /** Unique per message or staff action, so a retried delivery is applied once. */
  eventId: string;
  source: FactSource;
  /** The revision the sender read. A change made against an older state is refused, not merged blindly. */
  expectedRevision?: number;
  operations: Operation[];
}

export type ApplyResult =
  | { ok: true; state: OrderState; duplicate: boolean }
  | { ok: false; state: OrderState; error: string };

/** Fields that change what the order costs. */
const PRICING_ITEM_FIELDS: ReadonlySet<ItemField> = new Set(["supply", "category", "style", "quantity", "sizes", "method", "placements", "designSpot", "ownItemKind"]);
const PRICING_ORDER_FIELDS: ReadonlySet<OrderField> = new Set(["deadline", "fulfillment", "destinationZip", "forCompany"]);

const ITEM_FIELDS: readonly ItemField[] = ["supply", "category", "style", "color", "quantity", "sizes", "method", "placements", "designSpot", "ownItemKind"];
const MAX_ITEMS = 20;
const MAX_EVENT_IDS = 500;

export function unknownFact<T>(): Fact<T> {
  return { value: null, status: "unknown", source: null, said: null, confidence: null };
}

export function emptyItem(id: string): LineItem {
  return {
    id,
    supply: unknownFact(),
    category: unknownFact(),
    style: unknownFact(),
    color: unknownFact(),
    quantity: unknownFact(),
    sizes: unknownFact(),
    method: unknownFact(),
    placements: unknownFact(),
    designSpot: unknownFact(),
    ownItemKind: unknownFact(),
    notes: null,
    revision: 0,
  };
}

export function emptyOrder(): OrderState {
  return {
    revision: 0,
    pricingRevision: 0,
    items: [],
    deadline: unknownFact(),
    fulfillment: unknownFact(),
    destinationZip: unknownFact(),
    forCompany: unknownFact(),
    summaryConfirmedRevision: null,
    appliedEventIds: [],
  };
}

const OUTRANKS: Record<FactSource, number> = { staff: 4, customer: 3, legacy: 2, assistant: 1, default: 0 };

/**
 * The next value of a fact, or an error. A default never replaces anything known and is never confirmed;
 * the assistant's reading never replaces what staff set.
 */
function nextFact<T>(
  current: Fact<T>,
  value: T | null,
  source: FactSource,
  said: string | null,
  confidence: number | null,
  confirm: boolean,
): Fact<T> | { error: string } {
  if (source === "default") {
    if (confirm) return { error: "a default cannot be confirmed" };
    if (current.value !== null) return current; // an assumption never replaces what is known
    return { value, status: value === null ? "unknown" : "proposed", source, said: null, confidence: null };
  }
  if (current.source !== null && OUTRANKS[current.source] > OUTRANKS[source] && current.source !== "default" && current.source !== "legacy") {
    return { error: `a ${source} change cannot replace a value set by ${current.source}` };
  }
  if (value === null) return { value: null, status: "unknown", source, said, confidence };
  const changed = current.value !== null && !sameValue(current.value, value);
  const canConfirm = source === "customer" || source === "staff";
  const status: FactStatus = confirm && canConfirm ? "confirmed" : changed ? "corrected" : "proposed";
  return { value, status, source, said, confidence };
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function validItemValue(field: ItemField, value: unknown): string | null {
  if (value === null) return null;
  if (field === "quantity") return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 100_000 ? null : "quantity must be a whole number from 1 to 100,000";
  if (field === "sizes") {
    if (typeof value !== "object" || Array.isArray(value)) return "sizes must be a size-to-count map";
    return Object.values(value as object).every((count) => Number.isInteger(count) && (count as number) >= 0) ? null : "size counts must be whole numbers";
  }
  if (field === "placements") return Array.isArray(value) && value.every((spot) => typeof spot === "string" && spot.trim() !== "") ? null : "placements must be a list of spots";
  return typeof value === "string" && value.trim() !== "" ? null : `${field} must not be blank`;
}

/**
 * Applies one event to the order, all or nothing. A duplicate event id is accepted and changes nothing. A
 * stale `expectedRevision` is refused so the caller re-reads the latest state instead of overwriting it.
 */
export function applyChange(state: OrderState, event: ChangeEvent): ApplyResult {
  if (state.appliedEventIds.includes(event.eventId)) return { ok: true, state, duplicate: true };
  if (event.expectedRevision !== undefined && event.expectedRevision !== state.revision) {
    return { ok: false, state, error: `stale change: made against revision ${event.expectedRevision}, order is at ${state.revision}` };
  }

  let items = state.items.map((item) => ({ ...item }));
  const order = { deadline: state.deadline, fulfillment: state.fulfillment, destinationZip: state.destinationZip, forCompany: state.forCompany };
  let pricingChanged = false;
  let summaryConfirmed = false;
  const touched = new Set<string>();

  for (const operation of event.operations) {
    switch (operation.op) {
      case "add-item": {
        if (items.some((item) => item.id === operation.id)) return refuse(state, `item ${operation.id} already exists`);
        if (items.length >= MAX_ITEMS) return refuse(state, `an order holds at most ${MAX_ITEMS} items`);
        items.push(emptyItem(operation.id));
        pricingChanged = true;
        break;
      }
      case "remove-item": {
        if (!items.some((item) => item.id === operation.id)) return refuse(state, `no item ${operation.id}`);
        items = items.filter((item) => item.id !== operation.id);
        pricingChanged = true;
        break;
      }
      case "set-item": {
        const index = items.findIndex((item) => item.id === operation.id);
        const item = items[index];
        if (item === undefined) return refuse(state, `no item ${operation.id}`);
        const invalid = validItemValue(operation.field, operation.value);
        if (invalid !== null) return refuse(state, invalid);
        const current = item[operation.field] as Fact<unknown>;
        const next = nextFact(current, operation.value as unknown, event.source, operation.said ?? null, operation.confidence ?? null, operation.confirm === true);
        if ("error" in next) return refuse(state, next.error);
        if (next === current) break;
        items[index] = { ...item, [operation.field]: next };
        touched.add(item.id);
        if (PRICING_ITEM_FIELDS.has(operation.field) && !sameValue(current.value, next.value)) pricingChanged = true;
        break;
      }
      case "set-order": {
        const current = order[operation.field] as Fact<unknown>;
        const next = nextFact(current, operation.value as unknown, event.source, operation.said ?? null, operation.confidence ?? null, operation.confirm === true);
        if ("error" in next) return refuse(state, next.error);
        (order as Record<OrderField, Fact<unknown>>)[operation.field] = next;
        if (PRICING_ORDER_FIELDS.has(operation.field) && !sameValue(current.value, next.value)) pricingChanged = true;
        break;
      }
      case "set-notes": {
        const index = items.findIndex((item) => item.id === operation.id);
        const item = items[index];
        if (item === undefined) return refuse(state, `no item ${operation.id}`);
        items[index] = { ...item, notes: operation.notes };
        touched.add(item.id);
        break;
      }
      case "confirm-summary": {
        if (event.source !== "customer") return refuse(state, "only the customer can confirm the order summary");
        summaryConfirmed = true;
        break;
      }
    }
  }

  const changed = touched.size > 0 || pricingChanged || !sameValue(order, { deadline: state.deadline, fulfillment: state.fulfillment, destinationZip: state.destinationZip, forCompany: state.forCompany });
  const revision = changed ? state.revision + 1 : state.revision;
  return {
    ok: true,
    duplicate: false,
    state: {
      ...order,
      revision,
      pricingRevision: pricingChanged ? state.pricingRevision + 1 : state.pricingRevision,
      items: items.map((item) => (touched.has(item.id) ? { ...item, revision: item.revision + 1 } : item)),
      // Confirming locks in the state as it stands after this event; any later change needs a new confirmation.
      summaryConfirmedRevision: summaryConfirmed ? revision : state.summaryConfirmedRevision,
      appliedEventIds: [...state.appliedEventIds, event.eventId].slice(-MAX_EVENT_IDS),
    },
  };
}

function refuse(state: OrderState, error: string): ApplyResult {
  return { ok: false, state, error };
}

// ---------------------------------------------------------------------------
// Consistency checks and questions
// ---------------------------------------------------------------------------

export interface Conflict {
  itemId: string | null;
  kind: "sizes-exceed-quantity" | "sizes-short-of-quantity";
  detail: string;
}

export function sizeTotal(sizes: SizeBreakdown): number {
  return Object.values(sizes).reduce((sum, count) => sum + count, 0);
}

/** Contradictions that must be asked about or routed to staff before a quote or production. */
export function findConflicts(state: OrderState): Conflict[] {
  const conflicts: Conflict[] = [];
  for (const item of state.items) {
    const quantity = item.quantity.value;
    const sizes = item.sizes.value;
    if (quantity !== null && sizes !== null && Object.keys(sizes).length > 0) {
      const total = sizeTotal(sizes);
      if (total > quantity) conflicts.push({ itemId: item.id, kind: "sizes-exceed-quantity", detail: `sizes add up to ${total} but the quantity is ${quantity}` });
      else if (total < quantity) conflicts.push({ itemId: item.id, kind: "sizes-short-of-quantity", detail: `sizes add up to ${total} of ${quantity}` });
    }
  }
  return conflicts;
}

/** Categories that come in sizes, so a size breakdown is asked for. */
const SIZED: ReadonlySet<ProductCategory> = new Set(["tshirts", "performance-tees", "polos", "hoodies"]);

export interface OpenQuestion {
  itemId: string | null;
  field: ItemField | OrderField;
}

/**
 * What is still unknown, worked out from the whole accumulated state. A value already given, even as a
 * proposal, is never asked for again; a value that only a default filled still is, because a default is
 * not the customer's choice.
 */
export function openQuestions(state: OrderState): OpenQuestion[] {
  const questions: OpenQuestion[] = [];
  const known = (fact: Fact<unknown>) => fact.value !== null && fact.source !== "default";
  if (state.items.length === 0) questions.push({ itemId: null, field: "category" });
  for (const item of state.items) {
    const wanted: ItemField[] = ["supply", "category", "quantity", "method", "placements"];
    if (item.supply.value === "shop") wanted.push("style", "color");
    if (item.supply.value === "customer") wanted.push("ownItemKind");
    if (item.supply.value === "shop" && item.category.value !== null && SIZED.has(item.category.value)) wanted.push("sizes");
    for (const field of ITEM_FIELDS) if (wanted.includes(field) && !known(item[field])) questions.push({ itemId: item.id, field });
  }
  if (!known(state.deadline)) questions.push({ itemId: null, field: "deadline" });
  if (!known(state.fulfillment)) questions.push({ itemId: null, field: "fulfillment" });
  // A ZIP is only needed for shipping.
  if (state.fulfillment.value === "shipping" && !known(state.destinationZip)) questions.push({ itemId: null, field: "destinationZip" });
  return questions;
}

/** Whether a question about this field may be asked now: never when the accumulated state already holds the answer. */
export function mayAsk(state: OrderState, question: OpenQuestion): boolean {
  return openQuestions(state).some((open) => open.itemId === question.itemId && open.field === question.field);
}

/** A thing made for an older state of the order: an estimate, a preview, a follow-up draft. */
export interface Derived {
  /** pricingRevision for estimates; the item's revision for a preview of one item. */
  basedOnRevision: number;
  itemId?: string;
}

/** True when the order has moved on since this was made, so it must not be shown or used. */
export function isStale(state: OrderState, derived: Derived): boolean {
  if (derived.itemId === undefined) return derived.basedOnRevision !== state.pricingRevision;
  const item = state.items.find((candidate) => candidate.id === derived.itemId);
  return item === undefined || item.revision !== derived.basedOnRevision;
}

/** The newest artifact that is still current for the order, or null. An older one can never win. */
export function currentOf<T extends Derived>(state: OrderState, candidates: readonly T[]): T | null {
  return candidates.filter((candidate) => !isStale(state, candidate)).sort((a, b) => b.basedOnRevision - a.basedOnRevision)[0] ?? null;
}

/** Ready for a final quote or production handoff: nothing missing, nothing contradictory, summary confirmed as it stands. */
export function readyForQuote(state: OrderState): boolean {
  return state.items.length > 0 && openQuestions(state).length === 0 && findConflicts(state).length === 0 && state.summaryConfirmedRevision === state.revision;
}

// ---------------------------------------------------------------------------
// Summaries
// ---------------------------------------------------------------------------

const CATEGORY_NAMES: Record<ProductCategory, [string, string]> = {
  tshirts: ["t-shirt", "t-shirts"],
  "performance-tees": ["performance tee", "performance tees"],
  polos: ["polo", "polos"],
  hats: ["hat", "hats"],
  hoodies: ["hoodie", "hoodies"],
  other: ["item", "items"],
};

export function itemName(item: LineItem): string {
  const quantity = item.quantity.value;
  // The customer's own word for the garment wins over the category's name.
  const style = item.style.source !== "default" ? item.style.value : null;
  const category = item.category.value;
  const noun = style ?? (category !== null ? CATEGORY_NAMES[category][quantity === 1 ? 0 : 1] : "item");
  return [item.color.value, noun].filter(Boolean).join(" ");
}

function sizesText(sizes: SizeBreakdown): string {
  return Object.entries(sizes)
    .filter(([, count]) => count > 0)
    .map(([size, count]) => `${count} ${size}`)
    .join(", ");
}

/** One line per item, written from the state alone, for the customer's confirmation and the staff view. */
export function itemizedSummary(state: OrderState): string[] {
  return state.items.map((item) => {
    const parts = [`${item.quantity.value ?? "?"} ${itemName(item)}`];
    if (item.supply.value === "customer") parts.push("(customer's own)");
    if (item.supply.value === "shop") parts.push("(we supply)");
    if (item.style.source === "default" && item.style.value !== null) parts.push(`[assumed style: ${item.style.value}, not chosen by the customer]`);
    if (item.method.value !== null) parts.push(`- ${item.method.value === "dtf" ? "DTF print" : "embroidery"}`);
    if (item.placements.value !== null && item.placements.value.length > 0) parts.push(`on ${item.placements.value.join(" and ")}`);
    if (item.sizes.value !== null && Object.keys(item.sizes.value).length > 0) parts.push(`(sizes: ${sizesText(item.sizes.value)})`);
    return parts.join(" ");
  });
}

export function totalPieces(state: OrderState): number | null {
  let total = 0;
  for (const item of state.items) {
    if (item.quantity.value === null) return null;
    total += item.quantity.value;
  }
  return total;
}

// ---------------------------------------------------------------------------
// Older quotes
// ---------------------------------------------------------------------------

/** Reads "10 S, 20 M, 2 XL" or "S:10 M:20". Anything it cannot read whole gives null; the words are kept as said. */
export function parseSizeBreakdown(text: string | null): SizeBreakdown | null {
  if (text === null) return null;
  const parts = text.split(/[,;/]+|\band\b/i).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const sizes: SizeBreakdown = {};
  for (const part of parts) {
    const match = /^(\d+)\s*(?:x\s+)?([a-z0-9]{1,5})$/i.exec(part) ?? /^([a-z0-9]{1,5})\s*[:=x-]?\s*(\d+)$/i.exec(part);
    if (match === null) return null;
    const [count, size] = /^\d+$/.test(match[1] ?? "") ? [Number(match[1]), match[2] ?? ""] : [Number(match[2]), match[1] ?? ""];
    const key = size.toUpperCase();
    sizes[key] = (sizes[key] ?? 0) + count;
  }
  return sizes;
}

/** The flat columns an older quote row keeps (src/server/db.ts). */
export interface LegacyQuote {
  product: string | null;
  product_category: string | null;
  garment_color: string | null;
  quantity: number | null;
  size_breakdown: string | null;
  decoration_method: string | null;
  placement: string | null;
  garment_source: string | null;
  destination_zip: string | null;
  line_items: Array<{ description: string; color: string | null; quantity: number }> | null;
}

const CATEGORY_SET: ReadonlySet<string> = new Set(["tshirts", "performance-tees", "polos", "hats", "hoodies", "other"]);

function legacyFact<T>(value: T | null, said: string | null = null): Fact<T> {
  return value === null ? unknownFact() : { value, status: "proposed", source: "legacy", said, confidence: null };
}

/**
 * The order state for a quote saved before line items existed. Nothing is confirmed, because nobody
 * confirmed it in this form; a size text that can't be read whole stays as said, with no counts.
 * Multi-item quotes keep each line; their per-line details are only the description.
 */
export function fromLegacyQuote(quote: LegacyQuote): OrderState {
  const supply: SupplySource | null = quote.garment_source === "customer-supplied" ? "customer" : quote.garment_source === "we-supply" ? "shop" : null;
  const method: DecorationMethod | null = quote.decoration_method === "embroidery" || quote.decoration_method === "dtf" ? quote.decoration_method : null;
  const category = quote.product_category !== null && CATEGORY_SET.has(quote.product_category) ? (quote.product_category as ProductCategory) : null;
  const base = emptyOrder();
  const state: OrderState = { ...base, destinationZip: legacyFact(quote.destination_zip) };

  if (quote.line_items !== null && quote.line_items.length > 0) {
    state.items = quote.line_items.map((line, index) => ({
      ...emptyItem(`legacy-${index + 1}`),
      style: legacyFact(line.description, line.description),
      color: legacyFact(line.color),
      quantity: legacyFact(line.quantity > 0 ? line.quantity : null),
      supply: legacyFact(supply),
      method: legacyFact(method),
    }));
    return state;
  }
  if (quote.product === null && quote.quantity === null) return state;

  const sizes = parseSizeBreakdown(quote.size_breakdown);
  state.items = [
    {
      ...emptyItem("legacy-1"),
      supply: legacyFact(supply),
      category: legacyFact(category),
      style: legacyFact(quote.product, quote.product),
      color: legacyFact(quote.garment_color),
      quantity: legacyFact(quote.quantity !== null && quote.quantity > 0 ? quote.quantity : null),
      sizes: sizes === null ? { ...unknownFact<SizeBreakdown>(), said: quote.size_breakdown } : legacyFact(sizes, quote.size_breakdown),
      method: legacyFact(method),
      placements: legacyFact(quote.placement === null ? null : [quote.placement], quote.placement),
    },
  ];
  return state;
}
