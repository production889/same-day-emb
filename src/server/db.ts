import "server-only";

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { PriceEstimate } from "@/domain/pricing";
import type { ProjectBrief } from "@/domain/project";

import type { CustomerContact } from "./ai/intake-agent";

/**
 * Local SQLite database at data/sde.db (built into Node, nothing to install).
 *
 *   quotes          one row per chat: customer, job details, estimate, status
 *   quote_files     logo and preview images saved for a chat
 *   garment_orders  the blank-garment order a quote would need. Nothing is
 *                   sent to a distributor yet: rows stay "draft-not-sent"
 *                   until the SanMar / S&S connection and owner approval exist.
 *
 * This file lives on the machine running the site and holds customer contact
 * details. Move to a hosted database before the site goes public.
 */

export type QuoteStatus = "in-progress" | "awaiting-approval" | "approved" | "rejected";

export interface QuoteRecord {
  conversationId: string;
  status: Extract<QuoteStatus, "in-progress" | "awaiting-approval">;
  contact: CustomerContact;
  brief: ProjectBrief;
  productCategory: string | null;
  garmentColor: string | null;
  sizeBreakdown: string | null;
  estimate: PriceEstimate | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL,
  customer_name TEXT,
  customer_email TEXT,
  customer_phone TEXT,
  product TEXT,
  product_category TEXT,
  garment_color TEXT,
  quantity INTEGER,
  size_breakdown TEXT,
  decoration_method TEXT,
  placement TEXT,
  artwork TEXT,
  requested_date TEXT,
  destination_zip TEXT,
  special_requirements TEXT,
  conversation TEXT,
  suggested_style TEXT,
  per_piece_low REAL,
  per_piece_high REAL,
  total_low REAL,
  total_high REAL,
  setup_fee REAL,
  rush_percent REAL
);
CREATE TABLE IF NOT EXISTS quote_files (
  quote_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (quote_id, file_name)
);
CREATE TABLE IF NOT EXISTS garment_orders (
  quote_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  distributor TEXT,
  style TEXT,
  color TEXT,
  quantity INTEGER,
  size_breakdown TEXT,
  distributor_order_ref TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS quotes_status ON quotes (status, updated_at);
`;

/** Columns added after the first version. SQLite has no "ADD COLUMN IF NOT EXISTS", so check first. */
const LATER_QUOTE_COLUMNS: ReadonlyArray<[name: string, type: string]> = [
  ["final_per_piece", "REAL"],
  ["final_setup_fee", "REAL"],
  ["final_total", "REAL"],
  ["decided_at", "TEXT"],
  ["notified_at", "TEXT"],
];

function addMissingColumns(database: DatabaseSync): void {
  const existing = new Set(database.prepare("PRAGMA table_info(quotes)").all().map((column) => String(column.name)));
  for (const [name, type] of LATER_QUOTE_COLUMNS) {
    if (!existing.has(name)) database.exec(`ALTER TABLE quotes ADD COLUMN ${name} ${type}`);
  }
}

// Reuse one connection across hot reloads in development.
const globalStore = globalThis as typeof globalThis & { sdeDatabase?: DatabaseSync };

function db(): DatabaseSync {
  if (!globalStore.sdeDatabase) {
    const dir = path.join(process.cwd(), "data");
    mkdirSync(dir, { recursive: true });
    const database = new DatabaseSync(path.join(dir, "sde.db"));
    database.exec("PRAGMA journal_mode = WAL;");
    database.exec(SCHEMA);
    addMissingColumns(database);
    globalStore.sdeDatabase = database;
  }
  return globalStore.sdeDatabase;
}

/** Creates or updates the chat's quote row. An owner decision (approved / rejected) is never overwritten. */
export function saveQuote(record: QuoteRecord): void {
  const now = new Date().toISOString();
  const { brief, contact, estimate } = record;

  db()
    .prepare(
      `INSERT INTO quotes (
        id, created_at, updated_at, status, customer_name, customer_email, customer_phone,
        product, product_category, garment_color, quantity, size_breakdown, decoration_method,
        placement, artwork, requested_date, destination_zip, special_requirements, conversation,
        suggested_style, per_piece_low, per_piece_high, total_low, total_high, setup_fee, rush_percent
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        updated_at = excluded.updated_at,
        status = CASE WHEN quotes.status IN ('approved', 'rejected') THEN quotes.status ELSE excluded.status END,
        customer_name = excluded.customer_name,
        customer_email = excluded.customer_email,
        customer_phone = excluded.customer_phone,
        product = excluded.product,
        product_category = excluded.product_category,
        garment_color = excluded.garment_color,
        quantity = excluded.quantity,
        size_breakdown = excluded.size_breakdown,
        decoration_method = excluded.decoration_method,
        placement = excluded.placement,
        artwork = excluded.artwork,
        requested_date = excluded.requested_date,
        destination_zip = excluded.destination_zip,
        special_requirements = excluded.special_requirements,
        conversation = excluded.conversation,
        suggested_style = excluded.suggested_style,
        per_piece_low = excluded.per_piece_low,
        per_piece_high = excluded.per_piece_high,
        total_low = excluded.total_low,
        total_high = excluded.total_high,
        setup_fee = excluded.setup_fee,
        rush_percent = excluded.rush_percent`,
    )
    .run(
      record.conversationId,
      now,
      now,
      record.status,
      contact.name,
      contact.email,
      contact.phone,
      brief.product,
      record.productCategory,
      record.garmentColor,
      brief.quantity,
      record.sizeBreakdown,
      brief.decorationMethod,
      brief.placement,
      brief.artwork,
      brief.requestedDate,
      brief.destinationZip,
      brief.specialRequirements,
      brief.description,
      estimate?.suggestedStyle ?? null,
      estimate?.perPieceLow ?? null,
      estimate?.perPieceHigh ?? null,
      estimate?.totalLow ?? null,
      estimate?.totalHigh ?? null,
      estimate?.setupFee ?? null,
      estimate?.rushPercent ?? null,
    );

  if (record.status === "awaiting-approval") {
    // The blank-garment order this quote would need. Nothing is sent anywhere.
    db()
      .prepare(
        `INSERT INTO garment_orders (quote_id, status, distributor, style, color, quantity, size_breakdown, updated_at)
         VALUES (?, 'draft-not-sent', NULL, ?, ?, ?, ?, ?)
         ON CONFLICT (quote_id) DO UPDATE SET
           style = excluded.style, color = excluded.color, quantity = excluded.quantity,
           size_breakdown = excluded.size_breakdown, updated_at = excluded.updated_at
         WHERE garment_orders.status = 'draft-not-sent'`,
      )
      .run(
        record.conversationId,
        estimate?.suggestedStyle ?? null,
        record.garmentColor,
        brief.quantity,
        record.sizeBreakdown,
        now,
      );
  }
}

export function recordQuoteFile(conversationId: string, fileName: string, kind: "logo" | "mockup"): void {
  db()
    .prepare(
      `INSERT INTO quote_files (quote_id, file_name, kind, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (quote_id, file_name) DO UPDATE SET created_at = excluded.created_at`,
    )
    .run(conversationId, fileName, kind, new Date().toISOString());
}

// ---------------------------------------------------------------------------
// Back office reads and decisions. Callers must check the admin session first.
// ---------------------------------------------------------------------------

export const QUOTE_STATUSES = ["awaiting-approval", "in-progress", "approved", "rejected"] as const;

export interface QuoteRow {
  id: string;
  created_at: string;
  updated_at: string;
  status: QuoteStatus;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  product: string | null;
  product_category: string | null;
  garment_color: string | null;
  quantity: number | null;
  size_breakdown: string | null;
  decoration_method: string | null;
  placement: string | null;
  artwork: string | null;
  requested_date: string | null;
  destination_zip: string | null;
  special_requirements: string | null;
  conversation: string | null;
  suggested_style: string | null;
  per_piece_low: number | null;
  per_piece_high: number | null;
  total_low: number | null;
  total_high: number | null;
  setup_fee: number | null;
  rush_percent: number | null;
  final_per_piece: number | null;
  final_setup_fee: number | null;
  final_total: number | null;
  decided_at: string | null;
  notified_at: string | null;
}

export interface GarmentOrderRow {
  quote_id: string;
  status: string;
  distributor: string | null;
  style: string | null;
  color: string | null;
  quantity: number | null;
  size_breakdown: string | null;
}

export interface QuoteFileRow {
  file_name: string;
  kind: "logo" | "mockup";
}

export function listQuotes(status: QuoteStatus): QuoteRow[] {
  return db()
    .prepare("SELECT * FROM quotes WHERE status = ? ORDER BY updated_at DESC LIMIT 200")
    .all(status) as unknown as QuoteRow[];
}

export function countQuotesByStatus(): Record<QuoteStatus, number> {
  const counts: Record<QuoteStatus, number> = { "awaiting-approval": 0, "in-progress": 0, approved: 0, rejected: 0 };
  for (const row of db().prepare("SELECT status, count(*) AS total FROM quotes GROUP BY status").all()) {
    const status = QUOTE_STATUSES.find((option) => option === row.status);
    if (status) counts[status] = Number(row.total);
  }
  return counts;
}

export function getQuote(id: string): QuoteRow | null {
  return (db().prepare("SELECT * FROM quotes WHERE id = ?").get(id) as unknown as QuoteRow | undefined) ?? null;
}

export function getGarmentOrder(quoteId: string): GarmentOrderRow | null {
  const row = db().prepare("SELECT * FROM garment_orders WHERE quote_id = ?").get(quoteId);
  return (row as unknown as GarmentOrderRow | undefined) ?? null;
}

export function listQuoteFiles(quoteId: string): QuoteFileRow[] {
  return db()
    .prepare("SELECT file_name, kind FROM quote_files WHERE quote_id = ? ORDER BY file_name")
    .all(quoteId) as unknown as QuoteFileRow[];
}

/** Records the owner's decision. Only a quote that is awaiting approval can be decided. Returns false otherwise. */
export function decideQuote(
  id: string,
  decision: { approved: true; perPiece: number; setupFee: number } | { approved: false },
): boolean {
  const now = new Date().toISOString();
  if (!decision.approved) {
    const result = db()
      .prepare("UPDATE quotes SET status = 'rejected', decided_at = ?, updated_at = ? WHERE id = ? AND status = 'awaiting-approval'")
      .run(now, now, id);
    return result.changes === 1;
  }
  const result = db()
    .prepare(
      `UPDATE quotes SET status = 'approved', decided_at = ?, updated_at = ?,
              final_per_piece = ?, final_setup_fee = ?,
              final_total = round(? * coalesce(quantity, 0) + ?, 2)
        WHERE id = ? AND status = 'awaiting-approval'`,
    )
    .run(now, now, decision.perPiece, decision.setupFee, decision.perPiece, decision.setupFee, id);
  return result.changes === 1;
}

/** Marks the owner alert as sent. Returns true only for the first caller, so one quote sends one email. */
export function claimOwnerNotification(id: string): boolean {
  const result = db()
    .prepare("UPDATE quotes SET notified_at = ? WHERE id = ? AND notified_at IS NULL AND status = 'awaiting-approval'")
    .run(new Date().toISOString(), id);
  return result.changes === 1;
}

export function releaseOwnerNotification(id: string): void {
  db().prepare("UPDATE quotes SET notified_at = NULL WHERE id = ?").run(id);
}
