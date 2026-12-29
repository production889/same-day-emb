import "server-only";

import { randomUUID } from "node:crypto";

import type { PoolClient } from "pg";

import { reviewReasons, type ChangeKind, type Condition, type CountReason, type InventoryFields, type ReviewReason } from "@/domain/inventory";

import { requireAdmin } from "./auth";
import { pool } from "./db";

/**
 * In-house inventory: the shop's own shelves, counted by hand. Every exported function checks who is asking
 * itself: the office (owner and front office) only, like the Blanks page. Nothing here talks to S&S, and
 * no cost or price is stored. Rows are never deleted; a removed row is hidden and keeps its history.
 */

export interface InventoryItem extends InventoryFields {
  id: string;
  countedAt: string;
  countedBy: string;
  updatedAt: string;
  removedAt: string | null;
  reasons: ReviewReason[];
}

export interface InventoryChange {
  kind: ChangeKind;
  qtyBefore: number | null;
  qtyAfter: number;
  note: string | null;
  changedBy: string;
  changedAt: string;
}

interface ItemRow {
  id: string;
  category: string;
  style: string | null;
  brand: string | null;
  color: string;
  size: string;
  qty: number;
  condition: Condition;
  location: string | null;
  use_for: string | null;
  notes: string | null;
  flagged: boolean;
  counted_at: Date;
  counted_by: string;
  updated_at: Date;
  removed_at: Date | null;
}

const COLUMNS = "id::text, category, style, brand, color, size, qty, condition, location, use_for, notes, flagged, counted_at, counted_by, updated_at, removed_at";

function toItem(row: ItemRow): InventoryItem {
  const fields: InventoryFields = {
    category: row.category,
    style: row.style,
    brand: row.brand,
    color: row.color,
    size: row.size,
    qty: row.qty,
    condition: row.condition,
    location: row.location,
    useFor: row.use_for,
    notes: row.notes,
    flagged: row.flagged,
  };
  return {
    id: row.id,
    ...fields,
    countedAt: row.counted_at.toISOString(),
    countedBy: row.counted_by,
    updatedAt: row.updated_at.toISOString(),
    removedAt: row.removed_at?.toISOString() ?? null,
    reasons: reviewReasons(fields),
  };
}

export async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function logChange(client: PoolClient, itemId: string, kind: ChangeKind, before: number | null, after: number, by: string, note: string | null = null): Promise<void> {
  await client.query("INSERT INTO inventory_changes (id, item_id, kind, qty_before, qty_after, note, changed_by) VALUES ($1, $2, $3, $4, $5, $6, $7)", [randomUUID(), itemId, kind, before, after, note, by]);
}

/** Rows on the shelves (or, with removed, the ones taken off them), unsorted: the page groups them by box. */
export async function listInventory({ removed = false }: { removed?: boolean } = {}): Promise<InventoryItem[]> {
  await requireAdmin();
  const result = await (await pool()).query<ItemRow>(`SELECT ${COLUMNS} FROM inventory_items WHERE (removed_at IS NOT NULL) = $1`, [removed]);
  return result.rows.map(toItem);
}

export async function getInventoryItem(id: string): Promise<{ item: InventoryItem; history: InventoryChange[] } | null> {
  await requireAdmin();
  const database = await pool();
  const found = await database.query<ItemRow>(`SELECT ${COLUMNS} FROM inventory_items WHERE id = $1`, [id]);
  const row = found.rows[0];
  if (row === undefined) return null;
  const history = await database.query<{ kind: ChangeKind; qty_before: number | null; qty_after: number; note: string | null; changed_by: string; changed_at: Date }>(
    "SELECT kind, qty_before, qty_after, note, changed_by, changed_at FROM inventory_changes WHERE item_id = $1 ORDER BY changed_at DESC, id LIMIT 100",
    [id],
  );
  return {
    item: toItem(row),
    history: history.rows.map((row) => ({ kind: row.kind, qtyBefore: row.qty_before, qtyAfter: row.qty_after, note: row.note, changedBy: row.changed_by, changedAt: row.changed_at.toISOString() })),
  };
}

/** Values already used, offered as suggestions so the same brand and box are typed the same way. */
export async function inventoryChoices(): Promise<{ categories: string[]; brands: string[]; locations: string[] }> {
  await requireAdmin();
  const result = await (await pool()).query<{ field: "category" | "brand" | "location"; value: string }>(
    `SELECT DISTINCT 'category' AS field, category AS value FROM inventory_items WHERE removed_at IS NULL
     UNION SELECT DISTINCT 'brand', brand FROM inventory_items WHERE removed_at IS NULL AND brand IS NOT NULL
     UNION SELECT DISTINCT 'location', location FROM inventory_items WHERE removed_at IS NULL AND location IS NOT NULL`,
  );
  const of = (field: "category" | "brand" | "location") => result.rows.filter((row) => row.field === field).map((row) => row.value).sort((a, b) => a.localeCompare(b));
  return { categories: of("category"), brands: of("brand"), locations: of("location") };
}

export async function addInventoryItem(fields: InventoryFields): Promise<string> {
  const user = await requireAdmin();
  const id = randomUUID();
  await inTransaction(async (client) => {
    await client.query(
      `INSERT INTO inventory_items (id, category, style, brand, color, size, qty, condition, location, use_for, notes, flagged, counted_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [id, fields.category, fields.style, fields.brand, fields.color, fields.size, fields.qty, fields.condition, fields.location, fields.useFor, fields.notes, fields.flagged, user.name],
    );
    await logChange(client, id, "added", null, fields.qty, user.name);
  });
  return id;
}

/** Saves an item's details and count. A changed count is logged as a recount; other changes as details changed. */
export async function updateInventoryItem(id: string, fields: InventoryFields): Promise<boolean> {
  const user = await requireAdmin();
  return inTransaction(async (client) => {
    const before = await client.query<{ qty: number }>("SELECT qty FROM inventory_items WHERE id = $1 AND removed_at IS NULL FOR UPDATE", [id]);
    const old = before.rows[0];
    if (old === undefined) return false;
    const recounted = old.qty !== fields.qty;
    await client.query(
      `UPDATE inventory_items SET category = $2, style = $3, brand = $4, color = $5, size = $6, qty = $7, condition = $8, location = $9, use_for = $10, notes = $11, flagged = $12,
         updated_at = now(), counted_at = CASE WHEN $13::boolean THEN now() ELSE counted_at END, counted_by = CASE WHEN $13::boolean THEN $14::text ELSE counted_by END
       WHERE id = $1`,
      [id, fields.category, fields.style, fields.brand, fields.color, fields.size, fields.qty, fields.condition, fields.location, fields.useFor, fields.notes, fields.flagged, recounted, user.name],
    );
    await logChange(client, id, recounted ? "recounted" : "edited", old.qty, fields.qty, user.name);
    return true;
  });
}

/** Sets a new count, with why it changed. Nothing is logged when the count is the same. */
export async function setInventoryCount(id: string, qty: number, reason: CountReason, note: string | null): Promise<"saved" | "same" | "missing"> {
  const user = await requireAdmin();
  return inTransaction(async (client) => {
    const before = await client.query<{ qty: number }>("SELECT qty FROM inventory_items WHERE id = $1 AND removed_at IS NULL FOR UPDATE", [id]);
    const old = before.rows[0];
    if (old === undefined) return "missing";
    if (old.qty === qty) return "same";
    await client.query("UPDATE inventory_items SET qty = $2, counted_at = now(), counted_by = $3, updated_at = now() WHERE id = $1", [id, qty, user.name]);
    await logChange(client, id, reason, old.qty, qty, user.name, note);
    return "saved";
  });
}

/** Takes a row off the shelves (the sheet's crossed-out line), or puts it back. Its history stays. */
export async function setInventoryRemoved(id: string, removed: boolean, note: string | null): Promise<boolean> {
  const user = await requireAdmin();
  return inTransaction(async (client) => {
    const found = await client.query<{ qty: number }>(`UPDATE inventory_items SET removed_at = ${removed ? "now()" : "NULL"}, updated_at = now() WHERE id = $1 AND (removed_at IS NULL) = $2 RETURNING qty`, [id, removed]);
    const row = found.rows[0];
    if (row === undefined) return false;
    await logChange(client, id, removed ? "removed" : "restored", row.qty, row.qty, user.name, note);
    return true;
  });
}
